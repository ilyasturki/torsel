import type { ViewDef } from '../core/model.ts';

// localStorage, not the IndexedDB store: the home reads it while it renders.
const KEY = 'torsel.place';

export function visitTable(table: string): void {
	try {
		localStorage.setItem(KEY, JSON.stringify({ table }));
	} catch {
		// Private windows can refuse storage: the home then marks no table.
	}
}

export function lastTable(): string | null {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { table?: string | null };
		return stored.table ?? null;
	} catch {
		return null;
	}
}

function onPhone(): boolean {
	return matchMedia('(pointer: coarse), (max-width: 40rem)').matches;
}

/** A table opens on its rows, on a phone on its form when rows can be added; a chart only when it has nothing else. */
export function viewToOpen(views: ViewDef[], adds: boolean): ViewDef | undefined {
	const form = views.find((view) => view.type === 'entry');
	if (form !== undefined && adds && onPhone()) return form;
	return views.find((view) => view.type === 'grid' || view.type === 'list') ?? form ?? views[0];
}
