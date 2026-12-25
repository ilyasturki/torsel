import type { ViewDef } from '../core/model.ts';

// localStorage, not the IndexedDB store: the home reads it while it renders.
const KEY = 'torsel.place';

type Place = { table?: string; space?: string };

function place(): Place {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Place;
	} catch {
		return {};
	}
}

function keep(changed: Place): void {
	try {
		localStorage.setItem(KEY, JSON.stringify({ ...place(), ...changed }));
	} catch {
		// Private windows can refuse storage: the home then forgets where it was left.
	}
}

export function visitTable(table: string): void {
	keep({ table });
}

export function visitSpace(space: string): void {
	keep({ space });
}

export function lastTable(): string | null {
	return place().table ?? null;
}

export function lastSpace(): string | null {
	return place().space ?? null;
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
