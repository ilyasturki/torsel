import { goto } from '$app/navigation';

import { app } from '#lib/client/app.svelte.ts';
import { tableUrl } from '#lib/client/nav.ts';
import { applyWithUndo } from '#lib/client/toast.svelte.ts';
import { chartSetup, createView, reorder, shifted } from '#lib/core/actions.ts';
import { isDated, type FieldDef, type ViewDef, type ViewType } from '#lib/core/model.ts';
import { isUnnamed, names, screens, viewName } from '#lib/i18n/names.ts';
import { views as words } from '#lib/i18n/views.ts';
import type { IconName } from '#lib/ui/Icon.svelte';

import { pin } from './pin.svelte.ts';

export const VIEW_TYPES: { id: ViewType; icon: IconName }[] = [
	{ id: 'grid', icon: 'view-grid' },
	{ id: 'entry', icon: 'view-entry' },
	{ id: 'list', icon: 'view-list' },
	{ id: 'chart', icon: 'view-chart' }
];

export const viewIcon = (type: ViewType): IconName => `view-${type}`;

/** What a screen of a table is called: its own name, else what it shows. */
export function screenName(view: ViewDef): string {
	if (view.type !== 'chart' || !isUnnamed(view)) return viewName(view);
	const fields = app.ws.fields(view.table);
	const config = chartSetup(fields, view.config, app.ws.rows(view.table));
	const named = (id: string | null | undefined): FieldDef | undefined =>
		fields.find((field) => field.id === id);
	const x = named(config.x);
	const y = named(config.y);
	const agg = config.agg ?? 'count';
	if (x === undefined || (agg !== 'count' && y === undefined)) return viewName(view);
	const value = words.chartValue[agg](y?.name ?? '');
	if (!isDated(x.type)) return `${value} ${words.perField(x.name)}`;
	if (config.bucket === 'week') return `${value} ${words.perWeek}`;
	return config.bucket === 'month' ? `${value} ${words.perMonth}` : value;
}

/** `screenName` of each, numbering the twins. */
export function viewNames(views: ViewDef[]): string[] {
	const named = views.map(screenName);
	return named.map((name, at) => {
		const twin = named.slice(0, at).filter((other) => other === name).length;
		return twin === 0 ? name : `${name} ${twin + 1}`;
	});
}

export function unusedName(tableId: string, label: string): string {
	const taken = new Set(app.ws.views(tableId).flatMap((view) => [view.name, viewName(view)]));
	let unused = label;
	for (let n = 2; taken.has(unused); n += 1) unused = `${label} ${n}`;
	return unused;
}

export function addView(tableId: string, type: ViewType): void {
	const name = unusedName(tableId, names.views[type]);
	const cover = app.ws.fields(tableId).find((field) => field.type === 'image');
	const config = type === 'list' && cover !== undefined ? { cover: cover.id } : {};
	const { id, changes } = createView(app.ws, tableId, { name, type, config });
	applyWithUndo(changes, words.added(screens[type]));
	void goto(tableUrl(tableId, id));
}

/** Moves a view in the menu's order; the one on screen stays there, its address naming it once it is no longer first. */
export async function moveView(
	tableId: string,
	viewId: string,
	to: number,
	shown: string | undefined
): Promise<void> {
	const views = app.ws.views(tableId);
	const from = views.findIndex((view) => view.id === viewId);
	if (from === -1 || to === from || to < 0 || to >= views.length) return;
	const ids = shifted(
		views.map((view) => view.id),
		viewId,
		to - from
	);
	pin.table = tableId;
	pin.view = shown ?? null;
	applyWithUndo(reorder(app.ws, ids), words.moved(screenName(views[from])));
	if (shown !== undefined) {
		await goto(tableUrl(tableId, shown), { replaceState: true, reset: false });
	}
	pin.table = null;
	pin.view = null;
}
