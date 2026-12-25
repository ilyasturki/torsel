import { createBase, moveTable, reorder, shifted, updateRecord } from '../core/actions.ts';
import { assistant as said } from '../i18n/assistant.ts';
import { app } from './app.svelte.ts';
import { lastSpace, visitSpace } from './place.ts';
import { applyWithUndo } from './toast.svelte.ts';

/** What a table dragged from the home carries, for a row or a space's tab to take. */
export const DRAGGED_TABLE = 'application/x-torsel-table';

const picked = $state({ space: null as string | null });

/** The space the home shows and a new table goes to: the one last picked or visited. */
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

/** Puts a table at another's place among its space's, or `by` places along. */
export function placeTable(tableId: string, to: { at: string } | { by: number }): void {
	const table = app.ws.table(tableId);
	if (table === undefined) return;
	const ids = app.ws.tables(table.space).map((other) => other.id);
	const by = 'by' in to ? to.by : ids.indexOf(to.at) - ids.indexOf(tableId);
	if ('at' in to && !ids.includes(to.at)) return;
	applyWithUndo(reorder(app.ws, shifted(ids, tableId, by)), said.moveTablePlace(table.name));
}
