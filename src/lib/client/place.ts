import type { ViewDef } from '../core/model.ts';

// localStorage, not the IndexedDB store: the home reads it while it renders.
const KEY = 'torsel.place';

type Place = {
	table?: string;
	space?: string;
	views?: Record<string, string>;
	filtered?: Record<string, string>;
};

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

/** The display a computer comes back to; the form is not one there. */
export function visitView(view: ViewDef): void {
	if (onPhone() || view.type === 'entry') return;
	keep({ views: { ...place().views, [view.table]: view.id } });
}

export function visitFilter(table: string, field: string): void {
	keep({ filtered: { ...place().filtered, [table]: field } });
}

export function lastFiltered(table: string): string | undefined {
	return place().filtered?.[table];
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

/** A phone opens on the form when rows can be added; a computer on the last display used, else the rows. */
export function viewToOpen(views: ViewDef[], adds: boolean): ViewDef | undefined {
	const form = views.find((view) => view.type === 'entry');
	const phone = onPhone();
	if (form !== undefined && adds && phone) return form;
	const last = phone ? undefined : place().views?.[views[0]?.table ?? ''];
	const of = (type: ViewDef['type']) => views.find((view) => view.type === type);
	return views.find((view) => view.id === last) ?? of('grid') ?? of('list') ?? of('chart') ?? form;
}
