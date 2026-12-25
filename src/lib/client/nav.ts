import { firstView, openingView, rowsView, tableSlug, viewSlug } from './directory.svelte.ts';

export { AUTHORIZE, HOME, INVITATION, LOGIN, SETTINGS } from './paths.ts';

/** With no view, the one the table opens on; the table's first view sits at the bare URL. */
export function tableUrl(tableId: string, viewId?: string): string {
	const view = viewId ?? openingView(tableId);
	const table = `/app/t/${encodeURIComponent(tableSlug(tableId) ?? tableId)}`;
	return view === undefined || view === firstView(tableId)
		? table
		: `${table}/${encodeURIComponent(viewSlug(tableId, view) ?? view)}`;
}

/** The rows even on a phone, where a table opens on its form. */
export function rowsUrl(tableId: string): string {
	return tableUrl(tableId, rowsView(tableId));
}
