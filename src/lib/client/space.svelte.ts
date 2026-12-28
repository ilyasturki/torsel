import { createBase, moveTable, reorder, shifted, updateRecord } from '../core/actions.ts';
import { assistant as said } from '../i18n/assistant.ts';
import { app } from './app.svelte.ts';
import { lastSpace, visitSpace } from './place.ts';
import { applyWithUndo } from './toast.svelte.ts';

/** What a table dragged from the home carries, for a row or a space's tab to take. */
export const DRAGGED_TABLE = 'application/x-torsel-table';

const picked = $state({ space: null as string | null });

export function shownSpace(): string | undefined {
	void app.version;
	const spaces = app.ws.bases();
	const wanted = picked.space ?? lastSpace();
	return (spaces.find((space) => space.id === wanted) ?? spaces[0])?.id;
}

export function showSpace(id: string): void {
	picked.space = id;
	visitSpace(id);
}

export function addSpace(name: string): void {
	const made = createBase(app.ws, name);
	applyWithUndo(made.changes, said.newBase(name));
	showSpace(made.id);
}

/** The space not yet made, as `typing` names it. */
export const NEW_SPACE = '';

/** The space whose name is being typed in its tab. */
export const typing = $state({ space: null as string | null });

export function nameSpace(typed: string | null): void {
	const id = typing.space;
	typing.space = null;
	const name = typed?.trim();
	if (id === null || !name) return;
	if (id === NEW_SPACE) {
		addSpace(name);
		return;
	}
	const before = app.ws.base(id)?.name;
	if (before !== undefined && before !== name) {
		applyWithUndo(updateRecord(app.ws, id, { name }), said.renameBase(before, name));
	}
}

export function moveSpace(id: string, by: number): void {
	const ids = app.ws.bases().map((space) => space.id);
	const name = app.ws.base(id)?.name ?? '';
	applyWithUndo(reorder(app.ws, shifted(ids, id, by)), said.moveBase(name));
}

export function moveToSpace(tableId: string, spaceId: string): void {
	const made = moveTable(app.ws, tableId, spaceId);
	applyWithUndo(made.changes, said.moveTable(made.name, app.ws.base(spaceId)?.name ?? ''));
}

export function moveToNewSpace(tableId: string, name: string): void {
	const table = app.ws.table(tableId);
	if (table === undefined) return;
	const made = createBase(app.ws, name);
	const moved = updateRecord(app.ws, tableId, {
		space: made.id,
		order: app.ws.nextOrder(made.id, 'table')
	});
	applyWithUndo([...made.changes, ...moved], said.moveTable(table.name, name));
}

export function placeTable(tableId: string, to: { at: string } | { by: number }): void {
	const table = app.ws.table(tableId);
	if (table === undefined) return;
	const ids = app.ws.tables(table.space).map((other) => other.id);
	const by = 'by' in to ? to.by : ids.indexOf(to.at) - ids.indexOf(tableId);
	if ('at' in to && !ids.includes(to.at)) return;
	applyWithUndo(reorder(app.ws, shifted(ids, tableId, by)), said.moveTablePlace(table.name));
}
