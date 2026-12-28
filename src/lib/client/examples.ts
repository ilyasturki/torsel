import { createBase, deleteRecords, moveTable, updateRecord } from '../core/actions.ts';
import { SEEDED } from '../core/clock.ts';
import { imagesOf } from '../core/images.ts';
import { latestClock } from '../core/merge.ts';
import { DELETED, type Rec } from '../core/model.ts';
import type { SyncResponse } from '../core/protocol.ts';
import { DISCOVER, OWN } from '../discover/build.ts';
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

/** Before this device is erased: once removed, it gets none again. */
export function keepRemoval(): void {
	if (removed()) localStorage.setItem(REMOVED, 'removed');
}

const refused = (): boolean => localStorage.getItem(REMOVED) !== null;

/** `queue` has their photos sent to the account. */
async function plant(queue: boolean, wanted: () => Promise<boolean>): Promise<void> {
	const db = await app.store();
	if (db === undefined) return;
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

/** A device no account ever had, with nothing on it, starts with the examples. */
export async function seedDevice(): Promise<void> {
	await plant(false, async () => {
		const db = await app.store();
		return (
			(await db!.count('records')) === 0 &&
			(await app.meta('owner')) === undefined &&
			!refused()
		);
	});
}

/**
 * Before a store's first answer is taken in: a new account gets the examples, any other none of
 * them but the tables the person changed.
 */
export async function settleExamples({ newAccount, records }: SyncResponse): Promise<void> {
	if (newAccount) {
		await plant(true, async () => !refused());
		return;
	}
	const mine = [...app.ws.records.values()].filter(
		({ base }) => base === DISCOVER || base === OWN
	);
	const tables = mine.filter((rec) => rec.kind === 'table' && seeded(rec));
	const changed = tables.filter((table) =>
		mine.some(
			(rec) =>
				rec.kind !== 'view' &&
				(rec.id === table.id || rec.parent === table.id) &&
				latestClock(rec) !== SEEDED
		)
	);
	const kept = new Set(removed() ? [] : changed.map(({ id }) => id));
	for (const id of kept) {
		for (const { target } of app.ws.fields(id)) if (target != null) kept.add(target);
	}
	const dropped = new Set(tables.filter(({ id }) => !kept.has(id)).map(({ id }) => id));
	const gone = mine.filter((rec) => dropped.has(rec.id) || dropped.has(rec.parent));
	const out = new Set(gone);
	for (const space of mine.filter((rec) => rec.kind === 'base' && seeded(rec))) {
		const theirs = records.some(({ id }) => id === space.id);
		if (theirs || mine.every((rec) => rec === space || rec.base !== space.id || out.has(rec))) {
			gone.push(space);
		}
	}
	if (gone.length === 0) return;
	const db = await app.store();
	for (const { base, data } of gone) {
		for (const value of Object.values(data)) {
			for (const { id } of imagesOf(value)) await sent(db!, base, id);
		}
	}
	await app.unplant(gone.map(({ id }) => id));
	if (lastSpace() === DISCOVER) visitSpace('');
}

/** Takes the examples' space away, undoably; the tables the person made in it go to one of their own. */
export function removeExamples(): void {
	const { ws } = app;
	const theirs = ws.tables(DISCOVER).filter(({ id }) => !seeded(ws.get(id)!));
	const own = ws.bases().find((space) => space.id !== DISCOVER && space.role === null)?.id;
	const made =
		own === undefined && theirs.length > 0 ? createBase(ws, names[locale()].base) : undefined;
	const moved =
		own !== undefined
			? theirs.flatMap(({ id }) => moveTable(ws, id, own).changes)
			: theirs.flatMap(({ id }) => updateRecord(ws, id, { space: made!.id }));
	applyWithUndo(
		[...(made?.changes ?? []), ...moved, ...deleteRecords(ws, [DISCOVER])],
		words.examplesRemoved
	);
}
