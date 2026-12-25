import { CREATED, DELETED } from '../core/model.ts';
import type { Change, Rec } from '../core/model.ts';
import { MAX_BATCH } from '../core/events.ts';
import type {
	Action,
	AddSource,
	ClientEvent,
	ErrorKind,
	EventData,
	EventName,
	Picker,
	Reason,
	Screen
} from '../core/events.ts';
import { ERROR_KINDS } from '../core/events.ts';
import { ApiError, OFFLINE, apiBase, deviceToken, ownerHeader, watchRequests } from './api.ts';
import { me } from './session.svelte.ts';

const KEY = 'torsel.events';
const MAX_KEPT = 300;
const MAX_A_MINUTE = 60;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SEND_AFTER_MS = 5000;
const SLOW_MS = 1000;
const CORRECTION_MS = 60_000;

type Queue = { owner?: string; events: ClientEvent[] };

const session = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
	(byte % 36).toString(36)
).join('');
let seq = 0;
let screen: Screen = 'other';
// The server has no Umami: nothing more is kept for this launch.
let off = false;
let sending = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let minute = 0;
let inMinute = 0;

function read(): Queue {
	try {
		const held = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Queue | null;
		return Array.isArray(held?.events) ? held : { events: [] };
	} catch {
		return { events: [] };
	}
}

function write(queue: Queue): void {
	if (queue.events.length === 0) localStorage.removeItem(KEY);
	else localStorage.setItem(KEY, JSON.stringify(queue));
}

/** Nobody to count: no server, or signed out. Unknown, as at an offline start, is not signed out. */
function nobody(): boolean {
	if (apiBase() === null || me.account === null) return true;
	return import.meta.env.APP_BUILD && deviceToken() === null;
}

function event<N extends EventName>(name: N, data: EventData<N>, order: number): ClientEvent {
	const sent = data as Record<string, string | number>;
	return { name, at: Date.now(), seq: order, session, screen, data: sent };
}

function enqueue(owner: string | undefined, events: ClientEvent[]): void {
	const queue = read();
	if (owner !== undefined && queue.owner !== undefined && queue.owner !== owner) {
		queue.events = [];
	}
	queue.owner = owner ?? queue.owner;
	queue.events = [...queue.events, ...events].slice(-MAX_KEPT);
	write(queue);
	timer ??= setTimeout(() => void flush(), SEND_AFTER_MS);
}

/** Never throws and never waits: counting must not break what it counts. */
export function record<N extends EventName>(name: N, data: EventData<N>): void {
	try {
		if (off || nobody()) return;
		const now = Date.now();
		if (now - minute > 60_000) {
			minute = now;
			inMinute = 0;
		}
		if ((inMinute += 1) > MAX_A_MINUTE) return;
		enqueue(me.account?.id, [event(name, data, (seq += 1))]);
		keepLeft();
	} catch {
		// Storage full or refused: the event is dropped.
	}
}

export async function flush(leaving = false): Promise<void> {
	clearTimeout(timer);
	timer = undefined;
	if (sending) return;
	sending = true;
	let batch: ClientEvent[] = [];
	try {
		const base = apiBase();
		const queue = read();
		if (queue.events.length === 0) return;
		if (me.account === null || base === null) return write({ events: [] });
		// A request that cannot leave only adds an error to the console.
		if (me.account === undefined || !navigator.onLine) return;
		if (queue.owner !== undefined && queue.owner !== me.account.id) return write({ events: [] });
		const fresh = queue.events.filter((event) => Date.now() - event.at < MAX_AGE_MS);
		batch = fresh.slice(0, MAX_BATCH);
		// Out of the queue before they leave: a page closing never hears the answer, and would send them again.
		write({ owner: queue.owner, events: fresh.slice(MAX_BATCH) });
		const headers: Record<string, string> = {
			'content-type': 'application/json',
			...ownerHeader()
		};
		const token = deviceToken();
		if (token !== null) headers.authorization = `Bearer ${token}`;
		const response = await fetch(`${base}/api/events`, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				client: import.meta.env.APP_BUILD ? 'app' : 'web',
				version: import.meta.env.BUILD_VERSION,
				events: batch
			}),
			keepalive: leaving,
			signal: AbortSignal.timeout(10_000)
		});
		// The server's trouble: the batch waits for another try.
		if (response.status >= 500 || response.status === 429) return putBack(batch);
		const answer = (await response.json().catch(() => null)) as { on?: boolean } | null;
		if (answer?.on === false) {
			off = true;
			return write({ events: [] });
		}
		if (read().events.length > 0) timer ??= setTimeout(() => void flush(), SEND_AFTER_MS);
	} catch {
		// Offline: kept for later.
		putBack(batch);
	} finally {
		sending = false;
	}
}

function putBack(batch: ClientEvent[]): void {
	try {
		const queue = read();
		queue.owner ??= me.account?.id;
		queue.events = [...batch, ...queue.events].slice(-MAX_KEPT);
		write(queue);
	} catch {
		// Storage full or refused: the batch is dropped.
	}
}

// Since a form opened, a screen changed or the last row was added: the pause up to the first
// tap or key that enters something, then the time from it.
let taps = 0;
let since = 0;
let first = 0;

function restartMeter(): void {
	taps = 0;
	since = Date.now();
	first = 0;
}

const between = (from: number, to: number): number =>
	Math.min(Math.round((to - from) / 1000), 86_400);

function meter(): { taps: number; pause: number; seconds: number } {
	const now = Date.now();
	return {
		taps: Math.min(taps, 10_000),
		pause: between(since, first || now),
		seconds: between(first || now, now)
	};
}

// The forms holding something typed or chosen that no row has taken.
const dirty = new Set<AddSource>();
// A reload or a killed app runs no teardown: the next launch reads this and counts them as left.
const LEFT = 'torsel.left.';

function keepLeft(): void {
	try {
		if (dirty.size === 0 || off || nobody()) return localStorage.removeItem(LEFT + session);
		const events = [...dirty].map((from) => event('form_left', { from, ...meter() }, seq + 1));
		localStorage.setItem(LEFT + session, JSON.stringify({ owner: me.account?.id, events }));
	} catch {
		// Storage full or refused: the form is not counted.
	}
}

async function countLeft(): Promise<void> {
	// Each launch holds a lock for as long as it lives. Without locks (plain http) every other is taken for dead.
	void navigator.locks?.request(
		LEFT + session,
		{ ifAvailable: true },
		(lock) => lock && new Promise<never>(() => {})
	);
	const alive = (await navigator.locks?.query())?.held?.map((lock) => lock.name) ?? [];
	for (const key of Object.keys(localStorage)) {
		if (!key.startsWith(LEFT) || key === LEFT + session || alive.includes(key)) continue;
		const held = JSON.parse(localStorage.getItem(key) ?? 'null') as Queue | null;
		localStorage.removeItem(key);
		if (held !== null && !nobody()) enqueue(held.owner, held.events);
	}
}

export function openedScreen(next: Screen): void {
	screen = next;
	restartMeter();
	record('screen_opened', {});
}

export const currentScreen = (): Screen => screen;

/** A form on screen: what closing it says, when something typed or chosen in it was not added. */
export function openedForm(from: AddSource): () => void {
	restartMeter();
	return () => {
		if (dirty.delete(from)) record('form_left', { from, ...meter() });
		keepLeft();
	};
}

export function typedIn(from: AddSource): void {
	dirty.add(from);
	keepLeft();
}

const recent = new Map<string, { at: number; from: AddSource; group: number | undefined }>();

export function addedRow(from: AddSource, id: string, group: number | undefined): void {
	dirty.delete(from);
	recent.set(id, { at: Date.now(), from, group });
	record('row_added', { from, ...meter() });
	restartMeter();
	keepLeft();
}

// Fresh rows a person deleted, kept while bringing one back is still a correction.
const gone = new Map<string, { from: AddSource; added: number; at: number }>();

function corrected(id: string, how: 'edited' | 'deleted' | 'undone'): void {
	const row = recent.get(id);
	if (row === undefined) return;
	recent.delete(id);
	if (Date.now() - row.at >= CORRECTION_MS) return;
	if (how === 'deleted') gone.set(id, { from: row.from, added: row.at, at: Date.now() });
	record('row_corrected', { from: row.from, how });
}

function restored(changes: Change[]): void {
	for (const change of changes) {
		const row = gone.get(change.id);
		if (row === undefined || !(DELETED in change.set) || change.set[DELETED] === true) continue;
		gone.delete(change.id);
		if (Date.now() - row.at >= CORRECTION_MS) continue;
		recent.set(change.id, { at: row.added, from: row.from, group: undefined });
		record('row_corrected', { from: row.from, how: 'restored' });
	}
}

/** Before a person's changes are written: one that replaces what a fresh row held corrects it. */
export function beforeChange(changes: Change[], held: (id: string) => Rec | undefined): void {
	restored(changes);
	for (const change of changes) {
		if (change.kind !== 'row' || !recent.has(change.id)) continue;
		const data = held(change.id)?.data;
		if (change.set[DELETED] === true) corrected(change.id, 'deleted');
		else if (
			Object.entries(change.set).some(
				([key, value]) =>
					key !== CREATED &&
					key !== DELETED &&
					data?.[key] != null &&
					JSON.stringify(data[key]) !== JSON.stringify(value)
			)
		) {
			corrected(change.id, 'edited');
		}
	}
}

export function undidStep(group: number, inverse: Change[]): void {
	for (const [id, row] of recent) if (row.group === group) corrected(id, 'undone');
	restored(inverse);
}

export const dismissedPicker = (picker: Picker): void => record('picker_closed', { picker });

export function refused(action: Action, reason: Reason): void {
	record('action_refused', { action, reason });
}

/** A dead network counts only where the screen says so: the request alone may be work that syncs later. */
export function refusedOffline(action: Action, error: unknown): void {
	if (error instanceof ApiError && error.status === OFFLINE) refused(action, 'offline');
}

export function took(action: Action, ms: number): void {
	if (ms > SLOW_MS) record('slow_action', { action, ms: Math.min(Math.round(ms), 1_000_000) });
}

export function reasonOf(status: number): Reason {
	if (status <= 0) return 'offline';
	const named: Record<number, Reason> = {
		401: 'signed_out',
		403: 'forbidden',
		404: 'not_found',
		409: 'conflict',
		413: 'too_big',
		429: 'rate_limited'
	};
	return named[status] ?? (status >= 500 ? 'server' : 'invalid');
}

export function actionOf(path: string): Action {
	const [, , first, second] = path.split(/[/?]/u);
	const named: Record<string, Action> = {
		sync: 'sync',
		auth: 'sign_in',
		ai: 'assistant',
		shares: 'share',
		invitations: 'share',
		publications: 'publish',
		sources: 'source',
		lookup: 'lookup',
		connectors: 'lookup',
		blobs: 'image'
	};
	return (first === 'v1' ? named[second] : named[first]) ?? 'other';
}

const reported = new Set<string>();

/** The first frame in our own code, as `file:line:column`: a built chunk, or a source file under `dev`. */
export function placeIn(stack: string, origin: string): string | null {
	for (const line of stack.split('\n')) {
		const at = line.indexOf(origin);
		if (at === -1) continue;
		const found = /\/(?:_app|src)\/(?:[^\s:?)]*\/)?([^/\s:?)]+)(?:\?[^\s:)]*)?:(\d+):(\d+)/u.exec(
			line.slice(at + origin.length)
		);
		if (found !== null) return `${found[1]}:${found[2]}:${found[3]}`;
	}
	return null;
}

export function scriptError(error: unknown): void {
	// A server's refusal or a dead network is no fault of the code.
	if (!(error instanceof Error) || error instanceof ApiError) return;
	const place = placeIn(error.stack ?? '', location.origin);
	if (place === null || reported.has(place)) return;
	reported.add(place);
	const kind = (ERROR_KINDS as readonly string[]).includes(error.name)
		? (error.name as ErrorKind)
		: 'Error';
	record('script_error', { kind, place });
}

// Where a tap or a key starts entering: a field, an option or a stepper.
const ENTERS = 'input, textarea, [contenteditable], [data-enters]';

export function watchEvents(): () => void {
	const acted = (event: Event): void => {
		const leaving =
			event instanceof KeyboardEvent && (event.key === 'Escape' || event.key === 'Tab');
		if (!leaving && event.target instanceof Element && event.target.closest(ENTERS)) {
			first ||= Date.now();
		}
		if (dirty.size > 0) keepLeft();
	};
	const tap = (event: Event): void => {
		taps += 1;
		acted(event);
	};
	const failed = (event: ErrorEvent): void => scriptError(event.error);
	const rejected = (event: PromiseRejectionEvent): void => scriptError(event.reason);
	const online = (): void => void flush();
	const hidden = (): void => {
		if (document.visibilityState === 'hidden') void flush(true);
		else void flush();
	};
	const stopWatching = watchRequests((path, status, ms) => {
		if (status >= 400) refused(actionOf(path), reasonOf(status));
		took(actionOf(path), ms);
	});
	restartMeter();
	void countLeft().catch(() => {});
	window.addEventListener('pointerdown', tap, true);
	window.addEventListener('keydown', acted, true);
	window.addEventListener('error', failed);
	window.addEventListener('unhandledrejection', rejected);
	window.addEventListener('online', online);
	document.addEventListener('visibilitychange', hidden);
	timer ??= setTimeout(() => void flush(), SEND_AFTER_MS);
	return () => {
		stopWatching();
		window.removeEventListener('pointerdown', tap, true);
		window.removeEventListener('keydown', acted, true);
		window.removeEventListener('error', failed);
		window.removeEventListener('unhandledrejection', rejected);
		window.removeEventListener('online', online);
		document.removeEventListener('visibilitychange', hidden);
	};
}
