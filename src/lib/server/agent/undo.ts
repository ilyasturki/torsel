import { z } from 'zod';

import type { Change, Value } from '../../core/model.ts';
import { DELETED } from '../../core/model.ts';
import type { Workspace } from '../../core/workspace.ts';

/** A change that still stands, as its caller's history holds it. */
export type Undoable = { id: string; summary: string; changes: Change[]; before: Change[] };

export type History = { last(): Undoable | undefined };

export const UNDONE = z.strictObject({
	undone: z.string().describe('the change taken back'),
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

	const changes: Change[] = [];
	const kept = new Set<string>();
	// `before` runs last change first: a record changed twice ends on its earliest values.
	for (const change of action.before) {
		const data = written.get(change.id) ?? {};
		const touched = Object.keys(data).filter(
			(key) => !same(ws.get(change.id)?.data[key], data[key])
		);
		const made = change.set[DELETED] === true && !(DELETED in data);
		if (made) {
			if (touched.length === 0) changes.push(change);
			else kept.add(named(ws, change.id, touched));
			continue;
		}
		const set = Object.fromEntries(
			Object.entries(change.set).filter(([key]) => key in data && !touched.includes(key))
		);
		if (touched.length > 0) kept.add(named(ws, change.id, touched));
		if (Object.keys(set).length > 0) changes.push({ ...change, set });
	}
	return { changes, kept: [...kept] };
}
