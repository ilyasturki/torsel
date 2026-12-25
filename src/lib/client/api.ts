import { shell as words } from '../i18n/shell.ts';
import { locale } from '../i18n/runtime.ts';
import { OWNER_HEADER } from '../core/protocol.ts';
import { FORMER_ORIGIN, SITE_ORIGIN } from '../site/site.ts';

export class ApiError extends Error {
	public readonly status: number;

	public readonly payload: unknown;

	public constructor(status: number, message: string, payload?: unknown) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
		this.payload = payload;
	}
}

export const OFFLINE = 0;

export const NO_SERVER = -1;

// How long the sync waits on a silent network; an image upload takes as long as it takes.
export const ANSWER_WAIT_MS = 30_000;

// fetch says nothing while a body goes up, so it gets the time of a 5 kB/s line.
const UPLOAD_BYTES_PER_MS = 5;

let configured: string | null = null;

let credential: string | null = null;

// localStorage, not the IndexedDB store: these must be readable synchronously,
// before the boot's first request.
const SERVER_KEY = 'torsel.server';

const TOKEN_KEY = 'torsel.token';

// The keys of the servers left, each waiting for its own.
const KEPT_KEY = 'torsel.keys';

// One server because this list says so, never on a server's word.
const OWN_ADDRESSES: readonly string[] = [SITE_ORIGIN, FORMER_ORIGIN];

// The server an app build starts on, until another is chosen.
export const DEFAULT_SERVER = import.meta.env.DEFAULT_SERVER;

let restored = false;

// Deferred to call time: the server build imports this module, and Node has no `localStorage`.
function restore(): void {
	if (import.meta.env.APP_BUILD && !restored) {
		restored = true;
		credential = localStorage.getItem(TOKEN_KEY);
		let stored = localStorage.getItem(SERVER_KEY);
		// Signed in by a build that started on the former address and never wrote it down.
		if (stored === null && credential !== null && DEFAULT_SERVER === SITE_ORIGIN) {
			stored = FORMER_ORIGIN;
			localStorage.setItem(SERVER_KEY, stored);
		}
		configured = stored ?? (DEFAULT_SERVER || null);
	}
}

function persist(key: string, value: string | null): void {
	restored = true;

	if (!import.meta.env.APP_BUILD) {
		return;
	}

	if (value === null) {
		localStorage.removeItem(key);
	} else {
		localStorage.setItem(key, value);
	}
}

export function apiBase(): string | null {
	restore();

	if (configured !== null) {
		return configured;
	}

	return import.meta.env.APP_BUILD ? null : location.origin;
}

function serverOf(base: string): string {
	const address = URL.canParse(base) ? new URL(base).href.replace(/\/+$/u, '') : base;
	return OWN_ADDRESSES.includes(address) ? SITE_ORIGIN : address;
}

export function sameServer(one: string | null, other: string | null): boolean {
	return one !== null && other !== null && serverOf(one) === serverOf(other);
}

/** A key never follows to another server. True when one stayed behind or waits there: a restart takes that up. */
export function setApiBase(base: string): boolean {
	const from = apiBase();
	configured = base;
	persist(SERVER_KEY, base);
	if (from === null || sameServer(from, base)) {
		return false;
	}
	ownerTaken = false;
	return import.meta.env.APP_BUILD && swapKeys(from, base);
}

function keptKeys(): Record<string, string> {
	return JSON.parse(localStorage.getItem(KEPT_KEY) ?? '{}') as Record<string, string>;
}

// The key waiting at `to` is stored, not held: until a restart, nothing this page still has to say goes under it.
function swapKeys(from: string, to: string): boolean {
	const kept = keptKeys();
	const leaving = localStorage.getItem(TOKEN_KEY);
	const waiting = kept[serverOf(to)] ?? null;
	if (leaving !== null) {
		kept[serverOf(from)] = leaving;
	}
	delete kept[serverOf(to)];
	persist(KEPT_KEY, JSON.stringify(kept));
	persist(TOKEN_KEY, waiting);
	credential = null;
	return leaving !== null || waiting !== null;
}

export function forgetKeys(): void {
	persist(KEPT_KEY, null);
}

export function deviceToken(): string | null {
	restore();

	return credential;
}

// A refusal that arrives late says nothing of the key held since.
function dropToken(refused: string): void {
	if (refused === deviceToken()) {
		setDeviceToken(null);
	}
}

let writes = 0;

let afterWrites: (() => void) | null = null;

function runAfterWrites(): void {
	if (writes === 0 && afterWrites !== null) {
		const run = afterWrites;
		afterWrites = null;
		run();
	}
}

/** Runs `run` once no write is on its way, so two addresses are never written at once. */
export function whenNoWrite(run: () => void): void {
	afterWrites = run;
	runAfterWrites();
}

async function written<T>(send: () => Promise<T>): Promise<T> {
	writes += 1;
	try {
		return await send();
	} finally {
		writes -= 1;
		runAfterWrites();
	}
}

export function setDeviceToken(token: string | null): void {
	credential = token;
	persist(TOKEN_KEY, token);
	// A token belongs to its server, whatever a later build starts on.
	if (token !== null) {
		persist(SERVER_KEY, apiBase());
	}
}

let holder: () => string = () => '';

// An older server's CORS preflight refuses a header it doesn't know, and the request with it.
let ownerTaken = false;

export function takeOwner(taken: boolean): void {
	ownerTaken = taken;
}

/** Whose data this tab holds, sent with every request so the server refuses a write for another. */
export function holdFor(owner: () => string): void {
	holder = owner;
}

export function ownerHeader(): Record<string, string> {
	const owner = holder();
	return !ownerTaken || owner === '' ? {} : { [OWNER_HEADER]: owner };
}

function appHeaders(): Record<string, string> {
	return {
		'accept-language': locale(),
		'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone,
		...ownerHeader()
	};
}

/** Whose this token is at `base`; null when unanswered or unknown there, which signs nothing out. */
export async function accountAt(base: string): Promise<string | null> {
	const token = deviceToken();
	if (token === null) {
		return null;
	}
	const headers = new Headers({ authorization: `Bearer ${token}` });
	try {
		const signal = AbortSignal.timeout(10_000);
		const response = await fetch(`${base}/api/auth/session`, { headers, signal });
		const { user } = (await response.json()) as { user: { id: string } | null };
		return user?.id ?? null;
	} catch {
		return null;
	}
}

export async function checkServer(base: string): Promise<void> {
	let response: Response;
	try {
		response = await fetch(new URL('/api/health', base), {
			headers: { 'accept-language': locale() }
		});
	} catch {
		throw new ApiError(OFFLINE, words.unreachable);
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch {
		payload = undefined;
	}

	if (typeof payload !== 'object' || payload === null || !('ok' in payload)) {
		throw new ApiError(response.status, words.notTorsel);
	}

	if (!response.ok) {
		throw new ApiError(response.status, words.serverProblem);
	}
}

export type RequestOptions = {
	method?: string;
	body?: unknown;
	// Sent as is, in place of a JSON body.
	bytes?: Uint8Array<ArrayBuffer>;
	fetch?: typeof globalThis.fetch;
	timeout?: number;
};

function messageFrom(payload: unknown, fallback: string): string {
	if (typeof payload === 'object' && payload !== null && 'message' in payload) {
		const { message } = payload;
		if (typeof message === 'string' && message !== '') {
			return message;
		}
	}

	return fallback;
}

export function sentence(text: string): string {
	const capital = text.charAt(0).toUpperCase() + text.slice(1);
	return /[.!?…]$/u.test(capital) ? capital : `${capital}.`;
}

function refusal(status: number, payload: unknown): string {
	if (status === 401) {
		return words.sessionEnded;
	}
	return sentence(messageFrom(payload, words.requestFailed(status)));
}

/** A POST whose answer arrives as one JSON object per line. `EventSource` can't POST or send a bearer token. */
export function streamLines<T>(
	path: string,
	options: { body: unknown; signal: AbortSignal },
	onLine: (line: T) => void
): Promise<void> {
	// The server writes for as long as it streams.
	return written(() => readLines(path, options, onLine));
}

async function readLines<T>(
	path: string,
	options: { body: unknown; signal: AbortSignal },
	onLine: (line: T) => void
): Promise<void> {
	const base = apiBase();
	if (base === null) {
		throw new ApiError(NO_SERVER, words.noServer);
	}

	const headers = new Headers({
		'content-type': 'application/json',
		...appHeaders()
	});
	const token = deviceToken();
	if (token !== null) {
		headers.set('authorization', `Bearer ${token}`);
	}

	let response: Response;
	try {
		response = await fetch(`${base}${path}`, {
			method: 'POST',
			headers,
			body: JSON.stringify(options.body),
			signal: options.signal
		});
	} catch (error) {
		if (options.signal.aborted) {
			throw error;
		}
		throw new ApiError(OFFLINE, words.unreachable);
	}

	if (!response.ok || response.body === null) {
		const payload: unknown = await response.json().catch(() => undefined);
		if (response.status === 401 && token !== null) {
			dropToken(token);
		}
		throw new ApiError(response.status, refusal(response.status, payload), payload);
	}

	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) {
			return;
		}
		buffer += value;
		const lines = buffer.split('\n');
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			if (line !== '') {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion
				onLine(JSON.parse(line) as T);
			}
		}
	}
}

/** The bytes at `path`, with the credential `request` sends: an `<img>` can't carry the app's bearer token. */
export async function requestBlob(path: string): Promise<Blob> {
	const base = apiBase();
	if (base === null) {
		throw new ApiError(NO_SERVER, words.noServer);
	}

	const headers = new Headers(appHeaders());
	const token = deviceToken();
	if (token !== null) {
		headers.set('authorization', `Bearer ${token}`);
	}

	let response: Response;
	try {
		response = await fetch(`${base}${path}`, { headers });
	} catch {
		throw new ApiError(OFFLINE, words.unreachable);
	}

	if (!response.ok) {
		const payload: unknown = await response.json().catch(() => undefined);
		if (response.status === 401 && token !== null) {
			dropToken(token);
		}
		throw new ApiError(response.status, refusal(response.status, payload), payload);
	}

	return response.blob();
}

type Watcher = (path: string, status: number, ms: number) => void;

let watcher: Watcher | null = null;

/** Told how each `request` the server answered went. */
export function watchRequests(watch: Watcher): () => void {
	watcher = watch;
	return () => void (watcher = null);
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
	const { method = 'GET', body, bytes, timeout, fetch = globalThis.fetch } = options;

	const base = apiBase();

	if (base === null) {
		throw new ApiError(NO_SERVER, words.noServer);
	}

	const headers = new Headers(appHeaders());

	// SvelteKit's built server answers 403 to a cross-origin mutation with no content type, body or not.
	if (method !== 'GET') {
		headers.set(
			'content-type',
			bytes === undefined ? 'application/json' : 'application/octet-stream'
		);
	}

	const token = deviceToken();
	if (token !== null) {
		headers.set('authorization', `Bearer ${token}`);
	}

	const sent = bytes ?? (body === undefined ? undefined : JSON.stringify(body));
	const stall = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Restarted by each part of the answer: a long one on a slow line still lands.
	const wait = (extra = 0): void => {
		if (timeout === undefined) return;
		clearTimeout(timer);
		timer = setTimeout(() => stall.abort(), timeout + extra);
	};

	const started = performance.now();
	const send = () =>
		fetch(`${base}${path}`, {
			method,
			headers,
			body: sent,
			signal: stall.signal
		});
	let response: Response;
	wait((sent?.length ?? 0) / UPLOAD_BYTES_PER_MS);
	try {
		response = await (method === 'GET' ? send() : written(send));
	} catch {
		clearTimeout(timer);
		// An older server put back refuses the owner header in its preflight, which reads as offline; the app's token pins the account anyway.
		if (import.meta.env.APP_BUILD) takeOwner(false);
		throw new ApiError(OFFLINE, words.unreachable);
	}
	wait();

	let payload: unknown;
	let cut = false;

	if (response.status !== 204) {
		const heard = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
			transform(chunk, out) {
				wait();
				out.enqueue(chunk);
			}
		});
		try {
			const answer =
				timeout === undefined ? response : new Response(response.body?.pipeThrough(heard));
			payload = await answer.json();
		} catch {
			cut = true;
		}
	}
	clearTimeout(timer);

	watcher?.(path, response.status, performance.now() - started);

	if (!response.ok) {
		if (response.status === 401 && token !== null) {
			dropToken(token);
		}

		throw new ApiError(response.status, refusal(response.status, payload), payload);
	}

	if (cut) {
		throw new ApiError(OFFLINE, words.unreachable);
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return payload as T;
}
