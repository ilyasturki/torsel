import { z } from 'zod';

import { hasPath, SOURCE } from '../../core/access.ts';
import type { Change, Rec, Value } from '../../core/model.ts';
import { DELETED } from '../../core/model.ts';
import { compositeOf, partsMoved, partsWritten } from '../../core/parts.ts';
import type { Workspace } from '../../core/workspace.ts';

/** A change that still stands, as its caller's history holds it. */
export type Undoable = {
	id: string;
	summary: string;
	changes: Change[];
	before: Change[];
	earlier?: string[];
};

export type History = { last(): Undoable | undefined };

export const UNDONE = z.strictObject({
	undone: z.string().describe('the change taken back'),
	earlier: z
		.array(z.string())
		.optional()
		.describe(
			'writes made just before that one, last first, likely the same request: to take all of it back, call undo once for each'
		),
	kept: z
		.array(z.string())
		.optional()
		.describe('left as they are, having been changed since: tell the person')
});

const same = (a: Value | undefined, b: Value | undefined): boolean =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function named(ws: Workspace, id: string, keys: string[]): string {
	const rec = ws.get(id);
	if (rec?.kind !== 'row') return `${rec?.kind ?? 'record'} "${String(rec?.data.name ?? id)}"`;
	const of = keys.flatMap((key) => ws.field(key)?.name ?? []);
	const row = `"${ws.rowTitle(id) || id}" in ${ws.table(rec.parent)?.name ?? rec.parent}`;
	return of.length === 0 ? row : `${row} (${of.join(', ')})`;
}

/** The changes that take `action` back, leaving whatever no longer holds what it wrote. */
export function revert(ws: Workspace, action: Undoable): { changes: Change[]; kept: string[] } {
	const written = new Map<string, Record<string, Value>>();
	for (const change of action.changes) {
		written.set(change.id, { ...written.get(change.id), ...change.set });
	}

	/** What changed since in the choices or settings the action wrote. */
	const moved = (id: string, key: string): string[] =>
		partsMoved(
			ws.get(id)?.data[key],
			written.get(id)?.[key] ?? null,
			partsWritten(action.before, id, key)
		);

	const touchedIn = (id: string): string[] => {
		const rec = ws.get(id);
		const data = written.get(id) ?? {};
		// A sync rewrites a linked table's mark and choices on its own.
		const table = rec?.kind === 'field' ? ws.get(rec.parent) : rec;
		const synced = table?.data[SOURCE] != null ? [SOURCE, 'choices'] : [];
		return Object.keys(data).filter(
			(key) =>
				!synced.includes(key) &&
				(rec !== undefined && key === compositeOf(rec.kind)
					? moved(id, key).length > 0
					: !same(rec?.data[key], data[key]))
		);
	};
	// A linked table's changes write `deleted: null` on the records they create.
	const isMade = (change: Change): boolean =>
		change.set[DELETED] === true && written.get(change.id)?.[DELETED] !== true;
	const made = new Set(action.before.filter(isMade).map((change) => change.id));
	const filled = (table: string, field: string): boolean =>
		ws.rows(table).some((row) => !made.has(row.id) && (row.data[field] ?? '') !== '');
	// A linked table's rows are its source's: only the columns someone added to it are theirs.
	const inUse = (table: Rec): boolean =>
		table.data[SOURCE] == null
			? ws.rows(table.id).some((row) => !made.has(row.id))
			: ws
					.fields(table.id)
					.some(
						({ id }) =>
							!made.has(id) &&
							!hasPath(ws.get(id)) &&
							ws.rows(table.id).some((row) => (row.data[id] ?? '') !== '')
					);
	// A new table stays whole once renamed or given data of its own, a new field once filled.
	const held = new Set(
		[...made].filter((id) => {
			const rec = ws.get(id);
			if (rec?.kind === 'table') {
				return touchedIn(id).length > 0 || inUse(rec);
			}
			return rec?.kind === 'field' && !made.has(rec.parent) && filled(rec.parent, id);
		})
	);

	const changes: Change[] = [];
	const kept = new Set<string>();
	// `before` runs last change first: a record changed twice ends on its earliest values.
	for (const change of action.before) {
		const data = written.get(change.id) ?? {};
		const touched = touchedIn(change.id);
		if (isMade(change)) {
			const parent = ws.get(change.id)?.parent ?? '';
			if (touched.length === 0 && !held.has(change.id) && !held.has(parent)) changes.push(change);
			else kept.add(named(ws, change.id, touched));
			continue;
		}
		if (made.has(change.id)) continue;
		const composite = compositeOf(change.kind);
		const since = composite !== undefined && change.parts ? moved(change.id, composite) : [];
		const parts = change.parts?.filter((part) => !since.includes(part));
		const set = Object.fromEntries(
			Object.entries(change.set).filter(
				([key]) =>
					key in data &&
					(!touched.includes(key) || (key === composite && parts !== undefined && parts.length > 0))
			)
		);
		if (touched.length > 0) kept.add(named(ws, change.id, touched));
		if (Object.keys(set).length > 0) changes.push({ ...change, set, ...(parts && { parts }) });
	}
	return { changes, kept: [...kept] };
}
