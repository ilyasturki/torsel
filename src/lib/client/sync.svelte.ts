import { wallTime } from '../core/clock.ts';
import { latestClock } from '../core/merge.ts';
import type { Rec } from '../core/model.ts';
import { OTHER_OWNER, pushBatch } from '../core/protocol.ts';
import type { Cursor, SyncAnswer } from '../core/protocol.ts';
import { refused } from './events.ts';
import {
	ANSWER_WAIT_MS,
	ApiError,
	NO_SERVER,
	OFFLINE,
	deviceToken,
	forgetKeys,
	holdFor,
	request
} from './api.ts';
import { hideDrafts, storedKeys } from './drafts.ts';
import type { TakenBack, Unsent } from './app.svelte.ts';
import { app } from './app.svelte.ts';
import { keepRemoval, settleExamples } from './examples.ts';
import { countOutbox, flushOutbox, retryMissing } from './images.svelte.ts';
import type { Account } from './auth.ts';
import { logout, session } from './auth.ts';
import { forgetAccount, me } from './session.svelte.ts';
import { keepNotice, showToast } from './toast.svelte.ts';
import { share as shareWords } from '../i18n/share.ts';
import { shell as words } from '../i18n/shell.ts';

export type SyncStatus = 'idle' | 'offline' | 'signed-out' | 'other-account' | 'error';

// `pulled`: this session has asked the server for its records at least once, answered or not.
// `at`: when this device and the server last agreed.
// `aside`: the records the server won't take as they are, each left out until it changes or the page loads again.
export const sync = $state({
	status: 'idle' as SyncStatus,
	pulled: false,
	at: null as number | null,
	// The store belongs to an account, signed in or not.
	owned: false,
	// Where the server says this address moved to.
	movedTo: null as string | null,
	aside: [] as { id: string; clock: string; large: boolean }[]
});

/** Whether the tables this device will see soon are here: an address none of them answers to is unknown. */
export function caughtUp(): boolean {
	return me.asked && (!me.account || sync.pulled || sync.status !== 'idle');
}

const DEBOUNCE_MS = 1500;
const ROUNDS = 10;

// A browser refuses a keepalive body over 64 KiB.
const LEAVING_BYTES = 60_000;

// Apart from `owner`, which outlives a sign-out: the store's data stays bound to that account.
const SIGNED_IN = 'signedIn';

// Who the device is signed in as, for a screen opened with no server to ask.
export const EMAIL = 'email';

const utf8 = new TextEncoder();

let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | undefined;
let again = false;
let blocked = false;
// The stored one, at hand when the page goes and nothing can be awaited.
let cursor: Cursor = { watermark: 0 };
let shares: Record<string, Cursor> = {};

export function scheduleSync(delay = DEBOUNCE_MS): void {
	clearTimeout(timer);
	timer = setTimeout(() => void syncNow(), delay);
}

/** What a sync would still send: a record the server refused is not, until it changes. */
export function sendable(): Rec[] {
	const left = new Map(sync.aside.map(({ id, clock }) => [id, clock]));
	return app.dirtyRecords().filter((rec) => left.get(rec.id) !== latestClock(rec));
}

function setAside(rec: Rec, large: boolean): void {
	sync.aside.push({ id: rec.id, clock: latestClock(rec), large });
}

/** What the server took of a push; the rest is set aside. */
function accepted(push: Rec[], rejected: number[] = []): Rec[] {
	for (const at of rejected) setAside(push[at], false);
	return push.filter((_, at) => !rejected.includes(at));
}

const TITLE_LENGTH = 40;

export const short = (title: string): string =>
	title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH)}…` : title;

/** The first record set aside, named as the person knows it, and how many more there are; null when all that is left is deleted. */
export function asideText(): string | null {
	const [first, ...others] = sync.aside.filter(({ id }) => app.ws.live(id) !== undefined);
	if (first === undefined) return null;
	const rec = app.ws.get(first.id);
	const row = rec?.kind === 'row';
	const table = row ? (app.ws.table(rec.parent)?.name ?? '') : null;
	const title = row ? app.ws.rowTitle(first.id) : String(rec?.data.name ?? '');
	return words.notSynced(
		short(title) || words.untitled,
		table,
		others.length,
		[first, ...others].every(({ large }) => large)
	);
}

// Photos first when they are quick, so another device seldom gets a ref ahead of its bytes.
const PHOTOS_FIRST_MS = 3000;

let uploading = false;

/** An image holds no record back: one still going is left to go on behind the rows. */
async function sendImages(): Promise<void> {
	const behind = uploading;
	uploading = true;
	// The rows' own request says what is wrong with the network or the session.
	const sent = flushOutbox()
		.catch(() => undefined)
		.finally(() => (uploading = false));
	if (behind) return;
	await Promise.race([sent, new Promise((resolve) => setTimeout(resolve, PHOTOS_FIRST_MS))]);
}

async function readCursors(): Promise<void> {
	cursor = (await app.meta<Cursor>('cursor')) ?? { watermark: 0 };
	shares = await app.shares();
}

/** The cursors a request carries: an account nothing is shared with sends its own alone. */
const cursors = (): Cursor & { shares?: Record<string, Cursor> } =>
	Object.keys(shares).length === 0 ? cursor : { ...cursor, shares };

/** Read from this tab's memory: another tab may have handed the store to another account. */
const holding = (): { owner?: string } => (app.actor.user ? { owner: app.actor.user } : {});

holdFor(() => app.actor.user);

/** One entry per table, a later round's count added to the earlier one's. */
function added(before: Unsent[], more: Unsent[]): Unsent[] {
	const all = new Map(before.map((item) => [item.base, item]));
	for (const item of more) {
		all.set(item.base, { ...item, unsent: item.unsent + (all.get(item.base)?.unsent ?? 0) });
	}
	return [...all.values()];
}

/** The shared bases this page is leaving: their going is the person's own doing. */
export const leaving = new Set<string>();

const untold: { text: string; lost: boolean }[] = [];

function showUntold(): void {
	const said = untold.splice(0);
	const text = said.map((one) => one.text).join(' ');
	// What was typed is gone: the word of it waits to be read.
	if (said.some((one) => one.lost)) keepNotice(text);
	else showToast(text);
}

function tell({ gone, readOnly, deleted, unadded, refused }: TakenBack): void {
	const left = new Set(gone.map(({ base }) => base));
	const said = [
		...gone.map(({ base, name, unsent }) =>
			(leaving.delete(base) ? shareWords.left : shareWords.gone)(name, unsent)
		),
		...readOnly
			.filter(({ base }) => !left.has(base))
			.map(({ name, unsent }) => shareWords.readOnly(name, unsent))
	];
	if (unadded.length > 1) said.push(shareWords.rowsUnadded(unadded.length));
	else if (unadded.length > 0) {
		said.push(shareWords.rowUnadded(short(unadded[0]) || words.untitled));
	}
	if (deleted.length > 1) said.push(shareWords.rowsDeleted(deleted.length));
	else if (deleted.length > 0) {
		said.push(shareWords.rowDeleted(short(deleted[0]) || words.untitled));
	}
	if (said.length === 0 && refused) said.push(words.syncedRefused);
	if (said.length === 0) return;
	const lost =
		[...gone, ...readOnly].some(({ unsent }) => unsent > 0) ||
		unadded.length + deleted.length > 0 ||
		refused;
	untold.push({ text: said.join(' '), lost });
	// Said to nobody, the loss of what they wrote would go unnoticed.
	if (document.hidden) document.addEventListener('visibilitychange', showUntold, { once: true });
	else showUntold();
}

async function exchange(): Promise<void> {
	sync.aside = sync.aside.filter(({ id, clock }) => latestClock(app.ws.get(id)) === clock);
	const taken: TakenBack = { gone: [], readOnly: [], deleted: [], unadded: [], refused: false };
	try {
		await rounds(taken);
	} finally {
		// What an answer took back is gone from the store by now: no later sync finds it again.
		tell(taken);
	}
}

async function rounds(taken: TakenBack): Promise<void> {
	let whole = false;
	let found: string[] = [];
	// Before the records, so another device seldom gets a ref ahead of its bytes.
	await sendImages();
	let checked = false;
	let room = Infinity;
	let round = 0;
	// A store's first request only asks: what it sends of the examples depends on the account.
	// Not the watermark: it stays 0 for an account with no record of its own.
	let first = (await app.meta('syncedAt')) === undefined;
	while (round < ROUNDS) {
		const push = first ? [] : pushBatch(sendable()).slice(0, room);
		await readCursors();
		for (const base of found) shares[base] ??= { watermark: 0 };
		const named = Object.keys(shares);

		const asked = Date.now();
		const response = await request<SyncAnswer>('/api/sync', {
			method: 'POST',
			body: {
				...cursors(),
				...holding(),
				...(first && { first }),
				push,
				now: checked ? undefined : wallTime()
			},
			timeout: ANSWER_WAIT_MS
		}).catch((error: unknown) => {
			if (error instanceof ApiError && error.status === 413 && push.length > 0) return null;
			throw error;
		});
		if (response === null) {
			// Halved until the one too large is alone.
			if (push.length === 1) setAside(push[0], true);
			room = push.length === 1 ? Infinity : Math.floor(push.length / 2);
			continue;
		}
		round += 1;
		const skewed = 'skewed' in response;
		app.setTime(response.now, asked, skewed);
		if (skewed) {
			// Asked again without its time: a device never stays stuck on its clock.
			checked = true;
			continue;
		}

		if (first) await settleExamples(response);
		const settled = await app.settle(accepted(push, response.rejected), response, named);
		await readCursors();
		whole ||= Boolean(response.whole);
		taken.gone.push(...settled.gone);
		taken.readOnly = added(taken.readOnly, settled.readOnly);
		taken.deleted.push(...settled.deleted);
		taken.unadded.push(...settled.unadded);
		taken.refused ||= settled.refused;
		if (settled.refused) refused('sync', 'forbidden');
		found = (response.shared ?? [])
			.map(({ base }) => base.id)
			.filter((base) => !named.includes(base));

		if (sendable().length === 0 && found.length === 0) {
			break;
		}
		first = false;
	}
	if (whole || taken.gone.length + taken.readOnly.length > 0) await sendImages();
}

/** The network left during an exchange whose answer still came through. */
let dropped = false;

export async function syncNow(): Promise<void> {
	if (blocked || !me.account) {
		return;
	}
	if (running !== undefined) {
		again = true;
		return running;
	}

	running = (async () => {
		await app.load();
		do {
			again = false;
			dropped = false;
			try {
				await exchange();
				sync.status = dropped ? 'offline' : 'idle';
				sync.at = Date.now();
				retryMissing();
				app.onSynced?.();
			} catch (error) {
				if (!(error instanceof ApiError)) {
					sync.status = 'error';
					throw error;
				}
				if (error.status === OTHER_OWNER) {
					changedAccount();
					break;
				}
				if (error.status === 401) {
					me.account = null;
				}
				sync.status =
					error.status === OFFLINE ? 'offline' : error.status === 401 ? 'signed-out' : 'error';
				again = false;
			}
		} while (again);
	})().finally(() => {
		running = undefined;
		sync.pulled = true;
	});

	return running;
}

/** The browser is signed in as someone else: a fresh page claims the store, or says whose it is. */
function changedAccount(): void {
	blocked = true;
	// Before the reload takes the page: what awaits this sync must not take it for a good one.
	sync.status = 'other-account';
	// A reload would lose what only this tab's memory holds.
	if (app.saveFailed) return;
	hideDrafts(true);
	window.location.reload();
}

/** What fits of the unsent changes goes now, in a request that outlives the page. */
export function sendOnLeaving(): void {
	// Before its first answer, a store may hold examples this account is not to get.
	if (!started || blocked || !me.account || sync.at === null) {
		return;
	}
	const push: Rec[] = [];
	let size = 0;
	for (const rec of sendable()) {
		const bytes = utf8.encode(JSON.stringify(rec)).length + 1;
		if (size + bytes <= LEAVING_BYTES) {
			size += bytes;
			push.push(rec);
		}
	}
	if (push.length === 0) {
		return;
	}
	const asked = Date.now();
	const named = Object.keys(shares);
	void request<SyncAnswer>('/api/sync', {
		method: 'POST',
		body: { ...cursors(), ...holding(), push, now: wallTime() },
		fetch: (input, init) => fetch(input, { ...init, keepalive: true })
	}).then(
		(response) => {
			const skewed = 'skewed' in response;
			app.setTime(response.now, asked, skewed);
			if (skewed) {
				scheduleSync();
				return;
			}
			sync.at = Date.now();
			return app.settle(accepted(push, response.rejected), response, named).then(tell);
		},
		// Unsent, the records stay dirty for the next sync.
		() => undefined
	);
}

// A sign-in screen draws no draft, and a reload there could spend its link unanswered.
function redraw(): void {
	if (!app.saveFailed && !location.pathname.startsWith('/app/login')) window.location.reload();
}

function setDraftsHidden(hide: boolean): void {
	if (hideDrafts(hide)) redraw();
}

/** A store filled under another account never syncs into this one; a store with no owner joins it. */
export async function claimOwner(userId: string): Promise<boolean> {
	blocked = true;
	const owner = await app.meta<string>('owner');

	if (owner === undefined || owner === userId) {
		await keepRemoval();
		await app.setMeta('owner', userId);
		sync.owned = true;
		app.actor = { user: userId, path: 'device' };
		blocked = false;
		setDraftsHidden(false);
		return true;
	}

	if (await app.handOver(userId)) {
		return false;
	}

	sync.status = 'other-account';
	setDraftsHidden(true);
	return false;
}

let started = false;

/** The browser knows before a request fails: what needs the server says so at once. */
function lostConnection(): void {
	dropped = true;
	if (me.account && (sync.status === 'idle' || sync.status === 'error')) sync.status = 'offline';
}

export function startSync(): void {
	if (started) {
		void syncNow();
		return;
	}
	started = true;

	app.onChange = () => scheduleSync();
	window.addEventListener('online', () => {
		dropped = false;
		void syncNow();
	});
	window.addEventListener('offline', lostConnection);
	if (!navigator.onLine) lostConnection();
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			void syncNow();
		}
	});
	setInterval(() => void syncNow(), 60_000);
	void syncNow();
}

let retrying = false;

/** A server that didn't answer the boot gets asked again: `online` alone misses a server that is down. */
function retrySession(): void {
	if (retrying) {
		return;
	}
	retrying = true;

	const retry = (): void => {
		if (me.account === undefined) {
			void resolveSession();
		}
	};

	window.addEventListener('online', retry);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			retry();
		}
	});
	setInterval(retry, 60_000);
}

async function findAccount(): Promise<Account | null | undefined> {
	if (import.meta.env.APP_BUILD && deviceToken() === null) {
		return null;
	}

	try {
		const { user, movedTo } = await session();
		sync.movedTo = movedTo;
		return user;
	} catch (error) {
		if (!(error instanceof ApiError)) {
			throw error;
		}
		if (error.status === NO_SERVER) {
			return null;
		}
		if (await app.meta<boolean>(SIGNED_IN)) {
			sync.status = error.status === OFFLINE ? 'offline' : 'error';
		}
		retrySession();
		return undefined;
	}
}

async function settleSession(): Promise<void> {
	await app.load();
	sync.at = (await app.meta<number>('syncedAt')) ?? null;
	sync.owned = (await app.meta('owner')) !== undefined;
	await countOutbox();

	watchSignOuts();
	const signOuts = signedOutElsewhere;
	const account = await findAccount();
	if (account === undefined) {
		return;
	}

	if (account === null) {
		me.account = null;
		if (await app.meta<boolean>(SIGNED_IN)) {
			sync.status = 'signed-out';
		}
		setDraftsHidden(false);
		return;
	}

	await app.setMeta(SIGNED_IN, true);
	// That account's session ended while this tab was still asking about it.
	if (signOuts !== signedOutElsewhere) {
		await app.setMeta(SIGNED_IN, false);
		return;
	}
	// Nothing goes up before the store is known to be this account's.
	blocked = true;
	me.claiming = true;
	me.account = account;
	sync.status = 'idle';
	// Kept through a shortage of disk, where the browser would otherwise evict unsent changes.
	void navigator.storage?.persist?.();
	try {
		await readCursors();
		if (await claimOwner(account.id)) {
			await app.setMeta(EMAIL, account.email);
			startSync();
		}
	} finally {
		me.claiming = false;
	}
}

let settling: Promise<void> | undefined;

let signedOutElsewhere = 0;

export function resolveSession(): Promise<void> {
	settling ??= settleSession().finally(() => {
		settling = undefined;
		me.asked = true;
	});
	return settling;
}

let channel: BroadcastChannel | undefined;

// Lazily: the server build imports this module, and an open channel would keep the process alive.
function tabs(): BroadcastChannel {
	channel ??= new BroadcastChannel('torsel-auth');
	return channel;
}

let watching = false;

/** From before the first session request: the layout that follows the other tabs mounts after it, or not until it ends. */
function watchSignOuts(): void {
	if (watching) {
		return;
	}
	watching = true;

	tabs().addEventListener('message', ({ data }: MessageEvent<'signed-in' | 'signed-out'>) => {
		if (data === 'signed-out') {
			signedOutElsewhere += 1;
			// This tab's own `true` may have landed after the other tab's `false`.
			void app.setMeta(SIGNED_IN, false);
		}
	});
}

export function followOtherTabs(): () => void {
	const listener = ({ data }: MessageEvent<'signed-in' | 'signed-out'>): void => {
		if (data === 'signed-out') {
			// Drawn while the drafts were hidden, this tab would write over them.
			const stale = sync.status === 'other-account' && storedKeys().length > 0;
			me.account = null;
			sync.status = 'idle';
			if (stale) redraw();
		} else {
			// This tab's memory may hold another account's records, which a sync would push into this one.
			window.location.reload();
		}
	};

	tabs().addEventListener('message', listener);
	return () => {
		tabs().removeEventListener('message', listener);
	};
}

export async function adoptSession(): Promise<void> {
	await settling;
	forgetAccount();
	await resolveSession();
	tabs().postMessage('signed-in');
}

const LEFT = 'torsel.left';

/** True once, on the page that signing out of another account's screen led to. */
export function leftAnotherAccount(): boolean {
	const left = sessionStorage.getItem(LEFT) !== null;
	sessionStorage.removeItem(LEFT);
	return left;
}

/** False when the web server can't be told: a page can't clear its httpOnly session cookie. */
export async function signOut(leaveFor?: string): Promise<boolean> {
	try {
		await logout();
	} catch (error) {
		const gone = error instanceof ApiError && error.status === 401;
		if (!gone && !import.meta.env.APP_BUILD) {
			return false;
		}
	}

	await app.setMeta(SIGNED_IN, false);
	tabs().postMessage('signed-out');
	if (leaveFor === undefined) {
		me.account = null;
		sync.status = 'idle';
		setDraftsHidden(false);
	} else {
		// This page is not redrawn on the way out: signed out, it would show what it sealed.
		hideDrafts(false);
		sessionStorage.setItem(LEFT, '1');
		window.location.assign(leaveFor);
	}
	return true;
}

export async function eraseDevice(): Promise<void> {
	await keepRemoval();
	forgetKeys();
	return app.reset(['owner', SIGNED_IN, EMAIL, 'thread']);
}
