import { createBase, deleteRecords, moveTable, updateRecord } from '../core/actions.ts';
import { SEEDED } from '../core/clock.ts';
import { imagesOf } from '../core/images.ts';
import { latestClock } from '../core/merge.ts';
import { DELETED, type Change, type Rec } from '../core/model.ts';
import { numberedName } from '../core/names.ts';
import type { SyncResponse } from '../core/protocol.ts';
import { spaceOf } from '../core/workspace.ts';
import { DISCOVER, OWN, SPACE } from '../discover/ids.ts';
import { home as words } from '../i18n/home.ts';
import names from '../i18n/names.ts';
import { locale } from '../i18n/runtime.ts';
import { app } from './app.svelte.ts';
import { keepImage, sent } from './local.ts';
import { lastSpace, visitSpace } from './place.ts';
import { applyWithUndo } from './toast.svelte.ts';

// In localStorage, which erasing the device leaves.
const REMOVED = 'torsel.examples';

const seeded = (rec: Rec): boolean => Object.values(rec.clocks).includes(SEEDED);

const removed = (): boolean => app.ws.get(DISCOVER)?.data[DELETED] === true;

export async function keepRemoval(): Promise<void> {
	// An account's removal is its own: the next one made here still gets them.
	if (removed() && (await app.meta('owner')) === undefined) {
		localStorage.setItem(REMOVED, 'removed');
	}
}

const refused = (): boolean => localStorage.getItem(REMOVED) !== null;

/** `queue` has their photos sent to the account. */
async function plant(queue: boolean, wanted: () => Promise<boolean>): Promise<void> {
	const db = await app.store();
	// Neither the lock nor the photos' hashes exist over plain http.
	if (db === undefined || navigator.locks === undefined) return;
	// Two tabs opening at once would each make their own set.
	await navigator.locks.request('torsel.examples', async () => {
		if ((await db.get('records', DISCOVER)) !== undefined || !(await wanted())) return;
		const bare = app.ws.bases().every((space) => app.ws.tables(space.id).length === 0);
		const { starter } = await import('../discover/starter.ts');
		const { changes, images } = await starter(locale());
		for (const { ref, blob } of images) {
			await keepImage(db, ref, blob, queue ? DISCOVER : undefined);
		}
		if (bare) visitSpace(DISCOVER);
		await app.plant(changes);
	});
}

export async function seedDevice(): Promise<void> {
	await plant(false, async () => {
		const db = await app.store();
		return (
			(await db!.count('records')) === 0 && (await app.meta('owner')) === undefined && !refused()
		);
	});
}

const namesExamples = (rec: Rec): boolean => Object.values<unknown>(SPACE).includes(rec.data.name);

/**
 * An account may hold examples an older script made, under another id: the tables kept here go
 * into that space, so that there is no second one of its name.
 */
function intoTheirs(records: Rec[], gone: ReadonlySet<string>): Change[] {
	const space = app.ws.live(DISCOVER);
	const named = records.filter(
		(rec) => rec.kind === 'base' && !rec.data[DELETED] && namesExamples(rec)
	);
	const theirs = named[0];
	if (space === undefined || !namesExamples(space)) return [];
	if (theirs === undefined || named.some(({ id }) => id === DISCOVER)) return [];
	const staying = app.ws.everTables(DISCOVER).filter(({ id }) => !gone.has(id));
	if (staying.length === 0) return [];
	const held = new Map(records.map((rec) => [rec.id, rec]));
	const there = records.filter(
		(rec) =>
			rec.kind === 'table' && !rec.data[DELETED] && spaceOf(rec, (id) => held.get(id)) === theirs.id
	);
	const taken = there.map((rec) => String(rec.data.name));
	let order = Math.max(0, ...there.map((rec) => Number(rec.data.order) || 0));
	const moves = staying
		.toSorted((a, b) => Number(a.data.order) - Number(b.data.order))
		.map(({ id, kind, base, parent, data }): Change => {
			const name = numberedName(taken, String(data.name));
			taken.push(name);
			const set = { space: theirs.id, order: (order += 1), ...(name !== data.name && { name }) };
			return { id, kind, base, parent, set };
		});
	if (gone.has(DISCOVER)) return moves;
	const emptied: Change = {
		id: DISCOVER,
		kind: 'base',
		base: DISCOVER,
		parent: '',
		set: { [DELETED]: true }
	};
	return [...moves, emptied];
}

/**
 * Before a store's first answer is taken in: a new account gets the examples, any other none of
 * them but the tables the person changed.
 */
export async function settleExamples({ newAccount, records }: SyncResponse): Promise<void> {
	if (newAccount) {
		// The first sync goes on without them.
		await plant(true, async () => !refused()).catch((error: unknown) =>
			console.warn('no examples:', error)
		);
		return;
	}
	const mine = [...app.ws.records.values()].filter(({ base }) => base === DISCOVER || base === OWN);
	const tables = mine.filter((rec) => rec.kind === 'table' && seeded(rec));
	const changed = tables.filter((table) =>
		mine.some(
			(rec) =>
				rec.kind !== 'view' &&
				(rec.id === table.id || rec.parent === table.id) &&
				latestClock(rec) !== SEEDED
		)
	);
	// One moved to a space of its own was not removed with the examples.
	const kept = new Set(
		changed.filter((table) => !removed() || app.ws.spaceOf(table) !== DISCOVER).map(({ id }) => id)
	);
	for (const id of kept) {
		for (const { target } of app.ws.fields(id)) if (target != null) kept.add(target);
	}
	const dropped = new Set(tables.filter(({ id }) => !kept.has(id)).map(({ id }) => id));
	const gone = mine.filter((rec) => dropped.has(rec.id) || dropped.has(rec.parent));
	const out = new Set(gone);
	for (const space of mine.filter((rec) => rec.kind === 'base' && seeded(rec))) {
		const theirs = records.some(({ id }) => id === space.id);
		const holds = (rec: Rec): boolean =>
			rec !== space &&
			!out.has(rec) &&
			(rec.base === space.id ||
				(rec.kind === 'table' && !rec.data[DELETED] && app.ws.spaceOf(rec) === space.id));
		if (theirs || !mine.some(holds)) {
			gone.push(space);
		}
	}
	const moves = intoTheirs(records, new Set(gone.map(({ id }) => id)));
	if (gone.length === 0 && moves.length === 0) return;
	const db = await app.store();
	for (const { base, data } of gone) {
		for (const value of Object.values(data)) {
			for (const { id } of imagesOf(value)) await sent(db!, base, id);
		}
	}
	await app.unplant(gone.map(({ id }) => id));
	await app.settleIn(moves);
	if (lastSpace() !== DISCOVER) return;
	// With nothing outside the examples, the account's first space is empty.
	const elsewhere = records.some(({ kind, base }) => kind === 'table' && base !== DISCOVER);
	const joined = moves[0]?.set.space;
	if (joined !== undefined || elsewhere) visitSpace(String(joined ?? ''));
}

/** Where what is started among the examples goes: the first space of one's own, made if there is none. */
export function ownSpace(): { id: string; changes: Change[] } {
	const found = app.ws.bases().find((space) => space.id !== DISCOVER);
	return found === undefined
		? createBase(app.ws, names[locale()].base)
		: { id: found.id, changes: [] };
}

export function removeExamples(): void {
	const { ws } = app;
	const theirs = ws.tables(DISCOVER).filter(({ id }) => !seeded(ws.get(id)!));
	const own = theirs.length > 0 ? ownSpace() : undefined;
	const moved =
		own === undefined
			? []
			: own.changes.length > 0
				? theirs.flatMap(({ id }) => updateRecord(ws, id, { space: own.id }))
				: theirs.flatMap(({ id }) => moveTable(ws, id, own.id).changes);
	applyWithUndo(
		[...(own?.changes ?? []), ...moved, ...deleteRecords(ws, [DISCOVER])],
		words.examplesRemoved
	);
}
