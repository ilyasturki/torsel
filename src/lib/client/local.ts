import type { DBSchema, IDBPDatabase, IDBPTransaction } from 'idb';
import { openDB } from 'idb';

import type { ImageRef } from '../core/images.ts';
import type { Rec } from '../core/model.ts';
import { storedOff } from '../core/lookup.ts';
import { isSharedBase } from '../core/shared.ts';
import type { Cursor } from '../core/protocol.ts';
import type { ActionStatus } from '../core/thread.ts';
import { dropDrafts } from './drafts.ts';

export type Stored = { id: string; rec: Rec; dirty: boolean };

/** A row of its own: writing one reads nothing, so another tab's write can't lose it. */
export type Decision = { thread: string; id: string; status: ActionStatus };

const DECISION = 'decision:';

export const decisionKey = (id: string): string => `${DECISION}${id}`;

export const isDecisionKey = (key: string): boolean => key.startsWith(DECISION);

const decisionKeys = (): IDBKeyRange => IDBKeyRange.bound(DECISION, `${DECISION}\uffff`);

const SHARE = 'share:';

/** Where the cursor of a shared base is kept, apart from the others' for another tab's sake. */
export const shareKey = (base: string): string => `${SHARE}${base}`;

const shareKeys = (): IDBKeyRange => IDBKeyRange.bound(SHARE, `${SHARE}\uffff`);

/** An image not yet on the server, under `outboxKey`; its bytes stay in `images`. */
export type Outgoing = {
	base: string;
	ref: ImageRef;
	// The server will not take it as it is.
	refused?: boolean;
	// Given up by hand.
	dropped?: boolean;
	// Owed to no row as of the last pass: a hand-over doesn't wait for it.
	aside?: boolean;
};

export const outboxKey = (base: string, id: string): string => `${base}/${id}`;

type Schema = DBSchema & {
	records: { key: string; value: Stored };
	meta: { key: string; value: unknown };
	// Bytes by their sha-256, whichever base names them.
	images: { key: string; value: Blob };
	outbox: { key: string; value: Outgoing };
};

export type LocalDb = IDBPDatabase<Schema>;

type Both = ['records', 'meta'];

const BOTH: Both = ['records', 'meta'];

type All = ['records', 'meta', 'images', 'outbox'];

const ALL: All = ['records', 'meta', 'images', 'outbox'];

export async function openLocal(name = 'torsel', blocked?: () => void): Promise<LocalDb> {
	return openDB<Schema>(name, 2, {
		// A store this device already has holds records not yet sent: create only what it lacks.
		upgrade(db, oldVersion) {
			if (oldVersion < 1) {
				db.createObjectStore('records', { keyPath: 'id' });
				db.createObjectStore('meta');
			}
			if (oldVersion < 2) {
				db.createObjectStore('images');
				db.createObjectStore('outbox');
			}
		},
		// Another tab wants a newer version: this one is stale anyway, so it steps aside and reloads.
		blocking(_current, _next, event) {
			(event.target as IDBDatabase).close();
			window.location.reload();
		},
		blocked
	});
}

const OFF_REWRITTEN = 'lookupOff';

/** Once per device: a `null` stored since means an undo, not a switch-off. */
export async function rewriteStoredOff(db: LocalDb): Promise<void> {
	const tx = db.transaction(BOTH, 'readwrite');
	const meta = tx.objectStore('meta');
	if (!(await meta.get(OFF_REWRITTEN))) {
		const records = tx.objectStore('records');
		for (const stored of await records.getAll()) {
			const rec = storedOff(stored.rec);
			if (rec === undefined) continue;
			// Sent too: the server converted only what it held then. Another's table is theirs to send.
			await records.put({ ...stored, rec, dirty: stored.dirty || !isSharedBase(rec.base) });
		}
		await meta.put(true, OFF_REWRITTEN);
	}
	await tx.done;
}

export async function readMeta<T>(db: LocalDb, key: string): Promise<T | undefined> {
	return (await db.get('meta', key)) as T | undefined;
}

/** Commits in the caller's task: a self-committing transaction awaits callbacks a dying page never runs, and is aborted. */
export async function save(
	db: LocalDb,
	entries: Stored[],
	meta: Record<string, unknown> = {},
	gone: string[] = []
): Promise<void> {
	const tx = db.transaction(BOTH, 'readwrite');
	const records = tx.objectStore('records');
	const metaStore = tx.objectStore('meta');
	const writes: Promise<unknown>[] = [tx.done];
	try {
		for (const entry of entries) {
			writes.push(records.put(entry));
		}
		for (const id of gone) {
			writes.push(records.delete(id));
		}
		for (const [key, value] of Object.entries(meta)) {
			writes.push(value === undefined ? metaStore.delete(key) : metaStore.put(value, key));
		}
		tx.commit();
	} catch (error) {
		tx.abort();
		await Promise.allSettled(writes);
		throw error;
	}
	await Promise.all(writes);
}

export async function readShares(db: LocalDb): Promise<Record<string, Cursor>> {
	const tx = db.transaction('meta', 'readonly');
	const [keys, cursors] = await Promise.all([
		tx.store.getAllKeys(shareKeys()),
		tx.store.getAll(shareKeys()),
		tx.done
	]);
	return Object.fromEntries(
		keys.map((key, at) => [String(key).slice(SHARE.length), cursors[at] as Cursor])
	);
}

export async function readDecisions(db: LocalDb): Promise<Decision[]> {
	return (await db.getAll('meta', decisionKeys())) as Decision[];
}

/** Keeps a row whose status moved on after `sent` left. */
export async function forgetDecisions(db: LocalDb, sent: Decision[]): Promise<void> {
	const tx = db.transaction('meta', 'readwrite');
	await Promise.all([
		...sent.map(async ({ id, status }) => {
			const key = decisionKey(id);
			const stored = (await tx.store.get(key)) as Decision | undefined;
			if (stored?.status === status) {
				await tx.store.delete(key);
			}
		}),
		tx.done
	]);
}

/** One snapshot: what a write told the other tabs about, and the history as it stands now. */
export async function readWritten<T>(
	db: LocalDb,
	ids: string[],
	metaKey: string
): Promise<{ entries: Stored[]; meta: T | undefined }> {
	const tx = db.transaction(BOTH, 'readonly');
	const records = tx.objectStore('records');
	const [entries, meta] = await Promise.all([
		Promise.all(ids.map((id) => records.get(id))),
		tx.objectStore('meta').get(metaKey),
		tx.done
	]);
	return {
		entries: entries.filter((entry) => entry !== undefined),
		meta: meta as T | undefined
	};
}

function wipe(
	tx: IDBPTransaction<Schema, All, 'readwrite'>,
	drop: string[],
	owner?: string
): Promise<unknown[]> {
	const meta = tx.objectStore('meta');
	const writes: Promise<unknown>[] = [
		tx.objectStore('records').clear(),
		tx.objectStore('images').clear(),
		tx.objectStore('outbox').clear(),
		meta.delete(decisionKeys()),
		meta.delete(shareKeys()),
		tx.done
	];
	for (const key of ['cursor', 'history', 'invitations', 'sharedOut', 'syncedAt', ...drop]) {
		writes.push(meta.delete(key));
	}
	if (owner !== undefined) {
		writes.push(meta.put(owner, 'owner'));
	}
	tx.commit();
	return Promise.all(writes);
}

/** A cursor that outlived its records would keep the server from ever sending them again. */
export async function erase(db: LocalDb, drop: string[] = []): Promise<void> {
	await wipe(db.transaction(ALL, 'readwrite'), drop);
}

const ERASE_ORDER = 'torsel.erase';

/** localStorage is written at once: the order outlives a page that dies before the erase runs. */
export function orderErase(drop: string[]): void {
	localStorage.setItem(ERASE_ORDER, JSON.stringify(drop));
}

export async function eraseIfOrdered(db: LocalDb): Promise<void> {
	const order = localStorage.getItem(ERASE_ORDER);
	if (order === null) return;
	await erase(db, JSON.parse(order) as string[]);
	dropDrafts();
	localStorage.removeItem(ERASE_ORDER);
}

/** Whether a record or a decision here has yet to reach the server. */
export async function holdsUnsent(db: LocalDb): Promise<boolean> {
	return (
		(await db.count('meta', decisionKeys())) > 0 ||
		(await db.getAll('records')).some((entry) => entry.dirty)
	);
}

/** False, changing nothing, while a record, a decision or an image here hasn't reached the server. */
export async function handOver(db: LocalDb, owner: string): Promise<boolean> {
	const tx = db.transaction(ALL, 'readwrite');
	const stored = await tx.objectStore('records').getAll();
	const decisions = await tx.objectStore('meta').count(decisionKeys());
	const queued = await tx.objectStore('outbox').getAll();
	const outgoing = queued.filter((item) => !item.aside).length;
	if (decisions > 0 || outgoing > 0 || stored.some((entry) => entry.dirty)) {
		tx.commit();
		await tx.done;
		return false;
	}
	await wipe(tx, [], owner);
	return true;
}

/** Keeps an image's bytes here, and queues them for the server when `base` is given. */
export async function keepImage(
	db: LocalDb,
	ref: ImageRef,
	blob: Blob,
	base?: string
): Promise<void> {
	const tx = db.transaction(['images', 'outbox'], 'readwrite');
	await Promise.all([
		tx.objectStore('images').put(blob, ref.id),
		base === undefined
			? undefined
			: tx.objectStore('outbox').put({ base, ref }, outboxKey(base, ref.id)),
		tx.done
	]);
}

/** Queues again the images whose bytes are here and that `held` says the server lost. */
export async function requeueImages(
	db: LocalDb,
	named: Outgoing[],
	held: ReadonlySet<string>
): Promise<void> {
	const tx = db.transaction(['images', 'outbox'], 'readwrite');
	const kept = new Set(await tx.objectStore('images').getAllKeys());
	const outbox = tx.objectStore('outbox');
	const writes: Promise<unknown>[] = [tx.done];
	for (const { base, ref } of named) {
		const key = outboxKey(base, ref.id);
		if (kept.has(ref.id) && !held.has(key)) writes.push(outbox.put({ base, ref }, key));
	}
	await Promise.all(writes);
}

/** Forgets the images of a base and those `named`; how many of them never reached the server. */
export async function dropImages(db: LocalDb, base: string, named: string[]): Promise<number> {
	const tx = db.transaction(['images', 'outbox'], 'readwrite');
	const outbox = tx.objectStore('outbox');
	const queued = IDBKeyRange.bound(outboxKey(base, ''), outboxKey(base, '\uffff'));
	const [unsent] = await Promise.all([
		outbox.count(queued),
		outbox.delete(queued),
		...named.map((id) => tx.objectStore('images').delete(id)),
		tx.done
	]);
	return unsent;
}

export function readImage(db: LocalDb, id: string): Promise<Blob | undefined> {
	return db.get('images', id);
}

export async function readOutbox(db: LocalDb): Promise<(Outgoing & { blob: Blob })[]> {
	const tx = db.transaction(['images', 'outbox'], 'readonly');
	const queued = await tx.objectStore('outbox').getAll();
	const blobs = await Promise.all(queued.map(({ ref }) => tx.objectStore('images').get(ref.id)));
	await tx.done;
	return queued.flatMap((item, at) => {
		const blob = blobs[at];
		return blob === undefined ? [] : [{ ...item, blob }];
	});
}

export async function markOutbox(
	db: LocalDb,
	{ base, ref }: Outgoing,
	mark: Pick<Outgoing, 'refused' | 'dropped' | 'aside'>
): Promise<void> {
	const tx = db.transaction('outbox', 'readwrite');
	const key = outboxKey(base, ref.id);
	const kept = await tx.store.get(key);
	if (kept !== undefined) await tx.store.put({ ...kept, ...mark }, key);
	await tx.done;
}

export async function sent(db: LocalDb, base: string, id: string): Promise<void> {
	await db.delete('outbox', outboxKey(base, id));
}
