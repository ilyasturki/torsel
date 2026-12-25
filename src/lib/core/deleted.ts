import { parseClock } from './clock.ts';
import type { Change, Rec, Value } from './model.ts';
import { DELETED, isDeleted } from './model.ts';
import { numberedName } from './names.ts';
import { deletedBy } from './shared.ts';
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

/** Rows a guest deleted in one go from a table that is still there. */
export type DeletedRows = { table: string; by: string; at: number; rows: string[] };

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

function kept(records: Rec[], parent: Rec): Rec[] {
	return records.filter((rec) => !isDeleted(rec) || wentWith(rec, parent));
}

/** What comes back with `parent`: what is still there under it, and what went in the same step. */
function held(ws: Workspace, parent: Rec, kind: Rec['kind']): Rec[] {
	return kept(ws.everChildren(parent.id, kind), parent);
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
		const tables = kept(ws.everTables(base.id), base);
		if (isDeleted(base) && tables.length > 0) items.push(item(base, 'base', tables.length));
		for (const table of ws.everTables(base.id)) {
			// The server leaves a bare tombstone in place of a record it refused.
			if (!isDeleted(table) || wentWith(table, base) || typeof table.data.name !== 'string') {
				continue;
			}
			items.push(item(table, 'table', held(ws, table, 'row').length));
		}
	}
	return items.toSorted((a, b) => b.at - a.at);
}

export function deletedRows(ws: Workspace): DeletedRows[] {
	const steps: DeletedRows[] = [];
	for (const table of ws.bases().flatMap((base) => ws.tables(base.id))) {
		const gone = ws
			.everChildren(table.id, 'row')
			.flatMap((rec) => {
				const by = deletedBy(rec);
				return by === null ? [] : [{ id: rec.id, by, at: parseClock(rec.clocks[DELETED]).wall }];
			})
			.toSorted((a, b) => a.by.localeCompare(b.by) || a.at - b.at);
		let last: DeletedRows | undefined;
		for (const { id, by, at } of gone) {
			if (last?.by === by && at - last.at < ONE_STEP_MS) {
				last.rows.push(id);
				last.at = at;
			} else {
				last = { table: table.id, by, at, rows: [id] };
				steps.push(last);
			}
		}
	}
	return steps.toSorted((a, b) => b.at - a.at);
}

export function restoreRows(ws: Workspace, rows: string[]): Change[] {
	return rows.flatMap((id) => {
		const rec = ws.get(id);
		return rec === undefined ? [] : revive(rec);
	});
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

/** Brings a deleted table or base back whole; a table brings its space, and is numbered when its name was taken since. */
export function restoreDeleted(ws: Workspace, id: string): Change[] {
	const rec = ws.get(id);
	if (rec === undefined || !isDeleted(rec)) return [];
	if (rec.kind === 'base') {
		return [
			...revive(rec, { held: null }),
			...kept(ws.everTables(rec.id), rec).flatMap((table) => reviveTable(ws, table))
		];
	}
	const space = ws.spaceOf(rec);
	const base = ws.get(space);
	const name = numberedName(
		ws.tables(space).map((table) => table.name),
		rec.data.name as string
	);
	return [
		...(base === undefined ? [] : revive(base, { held: null })),
		...reviveTable(ws, rec, name === rec.data.name ? {} : { name })
	];
}
