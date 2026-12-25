import { chartSetup, listLayout } from '../../core/actions.ts';
import type { ChartData } from '../../core/chart.ts';
import { changeRanges } from '../../core/chart.ts';
import type { FormulaHits } from '../../core/conditions.ts';
import type { IdPrefix } from '../../core/ids.ts';
import { newId } from '../../core/ids.ts';
import { imagesOf, imagesValue } from '../../core/images.ts';
import type { ChartConfig, FieldDef, Rec, Value, ViewConfig, ViewDef } from '../../core/model.ts';
import { isDated } from '../../core/model.ts';
import type { Published, PublishedType } from '../../core/published.ts';
import { isPublishable } from '../../core/published.ts';
import type { SqlRow } from '../../core/sql.ts';
import type { Workspace } from '../../core/workspace.ts';
import { filteredRows, gridRows } from '../../views/grid.ts';

const FIELD_KEYS = [
	'name',
	'type',
	'step',
	'decimals',
	'grouping',
	'unit',
	'currency',
	'min',
	'max',
	'seconds',
	'dateStyle',
	'result'
] as const satisfies readonly (keyof FieldDef)[];

/** What the payload's figures come from: the owner's SQLite copy of the base, read in a worker. */
export type Compute = {
	computed(tableId: string): Promise<Map<string, SqlRow>>;
	/** What a filter's formula gives each row. */
	formula(tableId: string, stored: string): Promise<Map<string, unknown>>;
	chart(tableId: string, config: ChartConfig, only: string[] | null): Promise<ChartData | null>;
	spans(
		tableId: string,
		config: ChartConfig,
		ranges: [string, string][],
		only: string[] | null
	): Promise<(number | null)[]>;
};

export type Built = { published: Published; images: Set<string> };

class Minted {
	private readonly ids = new Map<string, string>();

	public of(prefix: IdPrefix, id: string): string {
		let fresh = this.ids.get(id);
		if (fresh === undefined) {
			fresh = newId(prefix);
			this.ids.set(id, fresh);
		}
		return fresh;
	}

	public known(id: string | null | undefined): string | null {
		return id == null ? null : (this.ids.get(id) ?? null);
	}
}

type Shown = { fields: FieldDef[]; rows: Rec[]; chart: ChartConfig | null; only: string[] | null };

/** The formulas a view filters its rows by, as stored. */
export function filterFormulas(config: ViewConfig): string[] {
	return (config.filters ?? []).flatMap(({ op, value }) =>
		op === 'formula' && typeof value === 'string' ? [value] : []
	);
}

function shown(
	ws: Workspace,
	view: ViewDef,
	computed: Map<string, SqlRow>,
	hits: FormulaHits
): Shown {
	const fields = ws.fields(view.table);
	const { config } = view;

	if (view.type === 'grid') {
		const hidden = new Set(config.hidden ?? []);
		return {
			fields: fields.filter((field) => !hidden.has(field.id)),
			rows: gridRows(ws, view.table, config, computed, hits),
			chart: null,
			only: null
		};
	}

	if (view.type === 'list') {
		const layout = listLayout(fields, config);
		const keep = new Set(
			[layout.group, layout.title, ...layout.show, layout.cover].map((field) => field?.id)
		);
		return {
			fields: fields.filter((field) => keep.has(field.id)),
			rows: filteredRows(ws, view.table, config, computed, hits),
			chart: null,
			only: null
		};
	}

	const setup = chartSetup(fields, config, ws.rows(view.table));
	const keep = new Set([setup.x, setup.agg === 'count' ? null : setup.y, setup.color]);
	return {
		fields: fields.filter((field) => keep.has(field.id)),
		rows: [],
		chart: setup,
		only:
			(config.filters ?? []).length === 0
				? null
				: filteredRows(ws, view.table, config, computed, hits).map((row) => row.id)
	};
}

function sentConfig(
	view: ViewDef,
	ids: Minted,
	ws: Workspace,
	chart: ChartConfig | null
): ViewConfig {
	const { config } = view;
	if (view.type === 'grid') {
		const widths: Record<string, number> = {};
		for (const [id, width] of Object.entries(config.widths ?? {})) {
			const fresh = ids.known(id);
			if (fresh !== null && typeof width === 'number') widths[fresh] = width;
		}
		return { widths };
	}
	if (view.type === 'list') {
		const layout = listLayout(ws.fields(view.table), config);
		return {
			group: ids.known(layout.group?.id),
			title: ids.known(layout.title?.id),
			show: layout.show.map((field) => ids.of('f', field.id)),
			cover: ids.known(layout.cover?.id)
		};
	}
	const setup = chart ?? {};
	return {
		kind: setup.kind,
		x: ids.known(setup.x),
		bucket: setup.bucket ?? null,
		agg: setup.agg,
		y: setup.agg === 'count' ? null : ids.known(setup.y),
		color: ids.known(setup.color),
		rolling: setup.rolling ?? null,
		goal: setup.goal
	};
}

/** A row's name as a link shows it; never an id, should the primary field be a link. */
function titleOf(ws: Workspace, rowId: string): string {
	const row = ws.live(rowId);
	const primary = row === undefined ? undefined : ws.primaryField(row.parent);
	if (row === undefined || primary === undefined || primary.type === 'link') return '';
	const value = row.data[primary.id];
	return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** The rows a link field points to, each by its title: stub tables in the payload's own ids. */
class Targets {
	private readonly tables = new Map<string, Published['targets'][number]>();
	private readonly ids = new Minted();

	public constructor(private readonly ws: Workspace) {}

	public table(tableId: string): string {
		return this.stub(tableId).id;
	}

	public row(tableId: string, rowId: string): string | null {
		const target = this.ws.live(rowId);
		if (target?.kind !== 'row' || target.parent !== tableId) return null;
		const stub = this.stub(tableId);
		const known = this.ids.known(rowId);
		if (known !== null) return known;
		const id = this.ids.of('r', rowId);
		stub.rows.push({ id, title: titleOf(this.ws, rowId) });
		return id;
	}

	private stub(tableId: string): Published['targets'][number] {
		let stub = this.tables.get(tableId);
		if (stub === undefined) {
			stub = { id: newId('t'), field: newId('f'), rows: [] };
			this.tables.set(tableId, stub);
		}
		return stub;
	}

	public list(): Published['targets'] {
		return [...this.tables.values()];
	}
}

/** The choice names the view shows: an option nothing shown holds stays on the server. */
function usedChoices(
	field: FieldDef,
	rows: Rec[],
	setup: ChartConfig | null,
	chart: ChartData | null
): Set<string> {
	const used = new Set<string>();
	for (const row of rows) {
		const value = row.data[field.id];
		for (const name of Array.isArray(value) ? value : [value]) {
			if (typeof name === 'string') used.add(name);
		}
	}
	for (const point of chart?.points ?? []) {
		if (setup?.x === field.id) used.add(point.x);
		if (setup?.color === field.id) used.add(point.series);
	}
	return used;
}

function fieldData(
	field: FieldDef,
	order: number,
	targets: Targets,
	used: Set<string>
): Record<string, Value> {
	const data: Record<string, Value> = { order };
	for (const key of FIELD_KEYS) {
		data[key] = field[key] as Value;
	}
	data.choices = field.choices
		.filter((choice) => used.has(choice.name))
		.map((choice) => ({ name: choice.name, color: choice.color }));
	if (field.type === 'link' && field.target !== null) data.target = targets.table(field.target);
	return data;
}

function cell(
	field: FieldDef,
	row: Rec,
	computed: Map<string, SqlRow>,
	targets: Targets,
	images: Set<string>
): Value | undefined {
	if (field.type === 'formula') return (computed.get(row.id)?.[field.id] ?? null) as Value;
	const value = row.data[field.id];
	if (value === undefined || value === null) return undefined;
	if (field.type === 'link') {
		return field.target === null || typeof value !== 'string'
			? undefined
			: (targets.row(field.target, value) ?? undefined);
	}
	if (field.type === 'image') {
		const refs = imagesOf(value);
		for (const ref of refs) images.add(ref.id);
		return imagesValue(refs) ?? undefined;
	}
	return value;
}

function chartFor(
	data: ChartData,
	fields: FieldDef[],
	setup: ChartConfig,
	ws: Workspace
): ChartData {
	const byId = new Map(fields.map((field) => [field.id, field]));
	const titled = (id: string | null | undefined) =>
		id != null && byId.get(id)?.type === 'link'
			? (value: string) => titleOf(ws, value)
			: (value: string) => value;
	const x = titled(setup.x);
	const series = titled(setup.color);
	return {
		points: data.points.map((point) => ({
			x: x(point.x),
			series: series(point.series),
			y: point.y
		})),
		xName: data.xName,
		agg: data.agg,
		yName: setup.agg === 'count' ? '' : data.yName,
		series: [...new Set(data.series.map(series))]
	};
}

/** The payload of a view's public link, or null when the view, its table or its base is gone, or it is an entry view. */
export async function buildPublished(
	ws: Workspace,
	viewId: string,
	compute: Compute
): Promise<Built | null> {
	const view = ws.view(viewId);
	const table = view === undefined ? undefined : ws.table(view.table);
	const base = table === undefined ? undefined : ws.base(table.space);
	if (view === undefined || table === undefined || base === undefined) return null;
	if (!isPublishable(view.type)) return null;

	const formulas =
		(view.type !== 'chart' || (view.config.filters ?? []).length > 0) &&
		ws.fields(table.id).some((field) => field.type === 'formula');
	const computed = formulas ? await compute.computed(table.id) : new Map<string, SqlRow>();
	const read = new Map<string, Map<string, unknown>>();
	for (const stored of filterFormulas(view.config)) {
		read.set(stored, await compute.formula(table.id, stored));
	}
	const picked = shown(ws, view, computed, (stored) => read.get(stored) ?? new Map());

	const ids = new Minted();
	const targets = new Targets(ws);
	const images = new Set<string>();

	let chart: ChartData | null = null;
	let spans: Published['spans'] = {};
	if (picked.chart !== null) {
		const data = await compute.chart(table.id, picked.chart, picked.only);
		if (data !== null) {
			const byDate = isDated(ws.field(picked.chart.x ?? '')?.type ?? 'text');
			// Readers' days differ from the server's by at most one.
			const days = [-1, 0, 1].map((by) =>
				new Date(Date.now() + by * 86_400_000).toISOString().slice(0, 10)
			);
			const ranges = changeRanges(data, picked.chart, byDate, days);
			if (ranges.length > 0) {
				const values = await compute.spans(table.id, picked.chart, ranges, picked.only);
				spans = Object.fromEntries(ranges.map((range, at) => [range.join(' '), values[at]]));
			}
		}
		chart = data === null ? null : chartFor(data, picked.fields, picked.chart, ws);
	}

	const fields = picked.fields.map((field, order) => ({
		id: ids.of('f', field.id),
		data: fieldData(field, order, targets, usedChoices(field, picked.rows, picked.chart, chart))
	}));

	const rows = picked.rows.map((row) => {
		const values: Record<string, Value> = {};
		for (const field of picked.fields) {
			const value = cell(field, row, computed, targets, images);
			if (value !== undefined) values[ids.of('f', field.id)] = value;
		}
		return { id: ids.of('r', row.id), values };
	});

	const published: Published = {
		base: { id: newId('b'), name: base.name },
		table: { id: newId('t'), name: table.name },
		view: {
			id: newId('v'),
			name: view.name,
			type: view.type as PublishedType,
			config: sentConfig(view, ids, ws, picked.chart)
		},
		fields,
		rows,
		targets: targets.list(),
		chart,
		spans
	};
	return { published, images };
}
