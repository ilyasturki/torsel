import { parseClock } from './clock.ts';
import type { Change, Rec, Value } from './model.ts';
import { DELETED, isDeleted } from './model.ts';
import { numberedName } from './names.ts';
import type { Workspace } from './workspace.ts';

export type DeletedItem = {
	kind: 'base' | 'table';
	id: string;
	name: string;
	/** When it was deleted, in ms. */
	at: number;
	/** The rows of a table, the tables of a base. */
	holds: number;
};

const ONE_STEP_MS = 1000;

/** Whether `rec` went in the same step as `parent`: undoing a creation deletes the children one by one, then the parent. */
function wentWith(rec: Rec, parent: Rec): boolean {
	if (!isDeleted(rec) || !isDeleted(parent)) return false;
	const own = rec.clocks[DELETED];
	const above = parent.clocks[DELETED];
	if (own === undefined || above === undefined || own > above) return false;
	const from = parseClock(own);
	const to = parseClock(above);
	return from.node === to.node && to.wall - from.wall < ONE_STEP_MS;
}

/** What comes back with `parent`: what is still there under it, and what went in the same step. */
function held(ws: Workspace, parent: Rec, kind: Rec['kind']): Rec[] {
	return ws.everChildren(parent.id, kind).filter((rec) => !isDeleted(rec) || wentWith(rec, parent));
}

function item(rec: Rec, kind: DeletedItem['kind'], holds: number): DeletedItem {
	return {
		kind,
		id: rec.id,
		name: rec.data.name as string,
		at: parseClock(rec.clocks[DELETED] ?? '').wall,
		holds
	};
}

/** The deleted tables, and the deleted bases that still hold one, the last deleted first. */
export function deletedItems(ws: Workspace): DeletedItem[] {
	const items: DeletedItem[] = [];
	for (const base of ws.everChildren('', 'base')) {
		const tables = held(ws, base, 'table');
		if (isDeleted(base) && tables.length > 0) items.push(item(base, 'base', tables.length));
		for (const table of ws.everChildren(base.id, 'table')) {
			// The server leaves a bare tombstone in place of a record it refused.
			if (!isDeleted(table) || wentWith(table, base) || typeof table.data.name !== 'string') {
				continue;
			}
			items.push(item(table, 'table', held(ws, table, 'row').length));
		}
	}
	return items.toSorted((a, b) => b.at - a.at);
}

function revive(rec: Rec, set: Record<string, Value> = {}): Change[] {
	return isDeleted(rec)
		? [
				{
					id: rec.id,
					kind: rec.kind,
					base: rec.base,
					parent: rec.parent,
					set: { ...set, [DELETED]: null }
				}
			]
		: [];
}

function reviveTable(ws: Workspace, table: Rec, set?: Record<string, Value>): Change[] {
	return [
		...revive(table, set),
		...(['field', 'view', 'row'] as const).flatMap((kind) =>
			held(ws, table, kind).flatMap((rec) => revive(rec))
		)
	];
}

/** Brings a deleted table or base back whole; a table brings its base, and is numbered when its name was taken since. */
export function restoreDeleted(ws: Workspace, id: string): Change[] {
	const rec = ws.get(id);
	if (rec === undefined || !isDeleted(rec)) return [];
	if (rec.kind === 'base') {
		return [...revive(rec), ...held(ws, rec, 'table').flatMap((table) => reviveTable(ws, table))];
	}
	const base = ws.get(rec.base);
	const name = numberedName(
		ws.tables(rec.base).map((table) => table.name),
		rec.data.name as string
	);
	return [
		...(base === undefined ? [] : revive(base)),
		...reviveTable(ws, rec, name === rec.data.name ? {} : { name })
	];
}
