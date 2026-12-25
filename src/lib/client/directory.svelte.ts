import { parseClock } from '../core/clock.ts';
import { DELETED, isDeleted, type Rec } from '../core/model.ts';
import { isSharedBase } from '../core/shared.ts';
import type { Dated, Named } from '../core/slug.ts';
import { resolveSlug, slugsOf } from '../core/slug.ts';
import { createdAt, tableDef, viewDef } from '../core/workspace.ts';
import { app } from './app.svelte.ts';
import { viewToOpen } from './place.ts';

type Level = { items: Named[]; slugs: Map<string, string>; first: string | undefined };

// Slugs this session has handed out: a renamed table or view keeps answering to its old one.
const handed = new Map<string, string>();
const former = new Map<string, string>();

function goneAt(rec: Rec): number | undefined {
	if (!isDeleted(rec)) return undefined;
	const clock = rec.clocks[DELETED];
	return clock === undefined ? 0 : parseClock(clock).wall;
}

function dated(rec: Rec, def: Named, parent?: Rec): Dated {
	const gone = [goneAt(rec), parent && goneAt(parent)].filter((at) => at !== undefined);
	return {
		...def,
		// A table shared with the account never takes the address of one of its own.
		at: isSharedBase(rec.base) ? Number.MAX_SAFE_INTEGER : createdAt(rec),
		gone: gone.length === 0 ? undefined : Math.min(...gone)
	};
}

// `ever` holds deleted ones too: a twin keeps its suffix when the older one goes.
function level(scope: string, live: Named[], ever: Dated[]): Level {
	const slugs = slugsOf(
		ever.toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id))
	);

	for (const [id, slug] of slugs) {
		const old = handed.get(`${scope}/${id}`);
		if (old !== undefined && old !== slug) former.set(`${scope}/${old}`, id);
		handed.set(`${scope}/${id}`, slug);
	}

	return { items: live, slugs, first: live[0]?.id };
}

const tables = $derived.by(() => {
	void app.version;
	return level(
		'',
		app.ws.everyBase().flatMap((base) => app.ws.tables(base.id)),
		app.ws
			.everChildren('', 'base')
			.flatMap((base) =>
				app.ws
					.everChildren(base.id, 'table')
					.map((rec) => dated(rec, tableDef(rec), app.ws.get(app.ws.spaceOf(rec))))
			)
	);
});

const views = $derived.by(() => {
	void app.version;
	return new Map(
		tables.items.map((table) => [
			table.id,
			level(
				table.id,
				app.ws.views(table.id),
				app.ws.everChildren(table.id, 'view').map((rec) => dated(rec, viewDef(rec)))
			)
		])
	);
});

function resolve(scope: string, segment: string, at: Level | undefined): string | undefined {
	if (at === undefined) return undefined;
	const id = resolveSlug(segment, at.items, at.slugs) ?? former.get(`${scope}/${segment}`);
	return at.items.some((item) => item.id === id) ? id : undefined;
}

export function tableSlug(tableId: string): string | undefined {
	return tables.slugs.get(tableId);
}

export function tableBySlug(segment: string): string | undefined {
	return resolve('', segment, tables);
}

app.tableNamed = tableBySlug;

export function viewSlug(tableId: string, viewId: string): string | undefined {
	return views.get(tableId)?.slugs.get(viewId);
}

export function viewBySlug(tableId: string, segment: string): string | undefined {
	return resolve(tableId, segment, views.get(tableId));
}

export function firstView(tableId: string): string | undefined {
	return views.get(tableId)?.first;
}

export function rowsView(tableId: string): string | undefined {
	return app.ws.views(tableId).find(({ type }) => type === 'grid' || type === 'list')?.id;
}

export function openingView(tableId: string): string | undefined {
	return viewToOpen(app.ws.views(tableId), app.canAddRows(tableId))?.id ?? firstView(tableId);
}
