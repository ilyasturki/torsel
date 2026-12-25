import { wallTime } from './clock.ts';
import { numberedName } from './names.ts';
import { newId } from './ids.ts';
import type { LookupSpec, NO_LOOKUP } from './lookup.ts';
import type {
	Change,
	ChartConfig,
	Choice,
	FieldDef,
	FieldType,
	FormatKey,
	Rec,
	Value,
	ViewConfig,
	ViewType
} from './model.ts';
import { CREATED, DELETED, FORMAT_OF, hasChoices, isDated, isDeleted, isNumeric } from './model.ts';
import { coerce, isDay, typeOfValues } from './values.ts';
import { spaceOf } from './workspace.ts';
import type { Workspace } from './workspace.ts';

export type FieldSpec = {
	name: string;
	type: FieldType;
	choices?: Choice[];
	target?: string | null;
	expr?: string | null;
	description?: string | null;
	auto?: boolean;
	lookup?: LookupSpec | typeof NO_LOOKUP | null;
} & Partial<Pick<FieldDef, FormatKey>>;

export type ViewSpec = { name: string; type: ViewType; config?: ViewConfig };

/** What a new record is called, in the language of whoever makes it. */
export type DefaultNames = {
	base: string;
	field: string;
	table: (number: number) => string;
	column: (number: number) => string;
	views: Record<ViewType, string>;
	copy: (name: string) => string;
};

function fieldSet(spec: FieldSpec, order: number): Record<string, Value> {
	const set: Record<string, Value> = { name: spec.name.trim(), type: spec.type, order };

	for (const key of FORMAT_OF[spec.type]) {
		const value = spec[key];
		if (value !== undefined && value !== null) {
			set[key] = value;
		}
	}
	if (hasChoices(spec.type)) {
		set.choices = (spec.choices ?? []).map((choice) => ({
			name: choice.name,
			color: choice.color
		}));
	}
	if (spec.type === 'link') {
		set.target = spec.target ?? null;
	}
	if (spec.type === 'formula') {
		set.expr = spec.expr ?? null;
	}
	if (spec.description !== undefined) {
		set.description = spec.description;
	}
	if (spec.type === 'text' && spec.lookup != null) {
		set.lookup = spec.lookup;
	}
	if (spec.auto === true) {
		set.auto = true;
	}

	return set;
}

function baseChange(ws: Workspace, id: string, name: string): Change {
	return {
		id,
		kind: 'base',
		base: id,
		parent: '',
		set: { name: name.trim(), order: ws.nextOrder('', 'base') }
	};
}

export function createBase(ws: Workspace, name: string): { id: string; changes: Change[] } {
	const id = newId('b');

	return { id, changes: [baseChange(ws, id, name)] };
}

// Fixed id: two offline devices making their first table converge on one base.
const HOME_BASE = 'b_home';

export function homeBase(ws: Workspace, names: DefaultNames): { id: string; changes: Change[] } {
	const existing = ws.base(HOME_BASE) ?? ws.bases()[0];
	if (existing !== undefined) {
		return { id: existing.id, changes: [] };
	}

	// Reviving a deleted home would bring back the tables hidden with it.
	return ws.get(HOME_BASE) === undefined
		? { id: HOME_BASE, changes: [baseChange(ws, HOME_BASE, names.base)] }
		: createBase(ws, names.base);
}

export function nextTableName(ws: Workspace, names: DefaultNames): string {
	const taken = new Set(
		ws.bases().flatMap((base) => ws.tables(base.id).map((table) => table.name))
	);
	let number = 1;
	while (taken.has(names.table(number))) number += 1;
	return names.table(number);
}

export function blankTable(
	ws: Workspace,
	names: DefaultNames,
	baseId?: string,
	wanted?: string
): { id: string; name: string; viewIds: string[]; changes: Change[] } {
	const home = baseId === undefined ? homeBase(ws, names) : { id: baseId, changes: [] };
	const name = wanted?.trim()
		? numberedName(
				ws.tables(home.id).map((table) => table.name),
				wanted
			)
		: nextTableName(ws, names);
	const made = createTable(
		ws,
		home.id,
		name,
		[{ name: names.field, type: 'text', auto: true }],
		() => defaultViews(names)
	);

	return {
		id: made.id,
		name,
		viewIds: made.viewIds,
		changes: [...home.changes, ...made.changes]
	};
}

/** What "the last time" is read on when a view does not say: a session and its items when the rows log several a day, else the choice with the most values. */
export function defaultMatch(fields: FieldDef[], rows: Rec[] = []): string[] {
	const keys = fields.filter((field) => field.type === 'choice' || field.type === 'link');
	const plan = sessionKeys(fields, keys, rows);
	if (plan !== null) return plan;
	const best = keys.toSorted((a, b) => b.choices.length - a.choices.length)[0];
	return best === undefined ? [] : [best.id];
}

function sessionKeys(fields: FieldDef[], keys: FieldDef[], rows: Rec[]): string[] | null {
	const date = fields.find((field) => isDated(field.type));
	if (date === undefined || keys.length < 2) return null;

	const days = new Map<string, Rec[]>();
	for (const row of rows) {
		const value = row.data[date.id];
		if (typeof value !== 'string' || value === '') continue;
		const day = value.slice(0, 10);
		const held = days.get(day);
		if (held === undefined) days.set(day, [row]);
		else held.push(row);
	}
	const busy = [...days.values()].filter((list) => list.length > 1);
	if (busy.length < 2 || busy.length * 2 < days.size) return null;

	const valuesOn = (field: FieldDef, list: Rec[]): number =>
		new Set(list.map((row) => row.data[field.id]).filter((value) => !blank(value))).size;
	const share = (field: FieldDef, test: (count: number) => boolean): number =>
		busy.filter((list) => test(valuesOn(field, list))).length / busy.length;
	const spread = (field: FieldDef): number => valuesOn(field, rows);

	const group = keys
		.filter((field) => spread(field) > 1 && share(field, (count) => count === 1) >= 0.8)
		.toSorted((a, b) => spread(a) - spread(b))[0];
	const item = keys
		.filter((field) => field !== group && share(field, (count) => count > 1) >= 0.5)
		.toSorted((a, b) => spread(b) - spread(a))[0];
	return group === undefined || item === undefined ? null : [group.id, item.id];
}

export function defaultViews(names: DefaultNames): ViewSpec[] {
	return [
		{ name: names.views.grid, type: 'grid', config: {} },
		{ name: names.views.entry, type: 'entry', config: {} }
	];
}

/** With no field list of its own, an entry view follows the table's fields, less the hidden ones. */
export function entryFields(all: FieldDef[], config: ViewConfig): FieldDef[] {
	const list =
		config.fields === undefined
			? all.filter((field) => !config.hidden?.includes(field.id))
			: config.fields
					.map((id) => all.find((field) => field.id === id))
					.filter((field) => field !== undefined);
	return list.filter((field) => field.type !== 'formula');
}

const blank = (value: Value | undefined): boolean =>
	value === null || value === undefined || value === '';

/** A row that leaves blank a field most rows fill was planned or skipped, not done: "last time" passes over it. */
export function doneRows(fields: FieldDef[], rows: Rec[]): (row: Rec) => boolean {
	const usual = fields.filter(
		(field) => rows.filter((row) => !blank(row.data[field.id])).length * 2 > rows.length
	);
	return (row) => usual.every((field) => !blank(row.data[field.id]));
}

export type ListLayout = {
	group: FieldDef | undefined;
	title: FieldDef | undefined;
	show: FieldDef[];
	cover: FieldDef | undefined;
};

export function listLayout(fields: FieldDef[], config: ViewConfig): ListLayout {
	const byId = new Map(fields.map((field) => [field.id, field]));
	const group =
		config.group === null
			? undefined
			: config.group === undefined
				? (fields.find((field) => isDated(field.type)) ??
					fields.find((field) => field.type === 'choice'))
				: byId.get(config.group);
	const title = config.title
		? byId.get(config.title)
		: fields.find(
				(field) => (field.type === 'text' || field.type === 'choice') && field.id !== group?.id
			);
	const picked = config.cover ? byId.get(config.cover) : undefined;
	const cover = picked?.type === 'image' ? picked : undefined;
	const show =
		config.show === undefined
			? fields
					.filter(
						(field) => field.id !== group?.id && field.id !== title?.id && field.type !== 'image'
					)
					.slice(0, 4)
			: config.show.map((id) => byId.get(id)).filter((field) => field !== undefined);

	return {
		group,
		title,
		show: show.filter((field) => field.id !== cover?.id),
		cover
	};
}

const charted = (field: FieldDef): boolean => isDated(field.type) || field.type === 'choice';

/** The view's own axis; one saved before only a date or a choice could be gives way to either. */
function chartAxis(fields: FieldDef[], saved: string | null | undefined): string | null {
	const own = fields.find((field) => field.id === saved);
	if (own !== undefined && charted(own)) return own.id;
	return (
		fields.find((field) => isDated(field.type))?.id ??
		fields.find((field) => field.type === 'choice')?.id ??
		own?.id ??
		null
	);
}

const DAY = 86_400_000;
const BUCKETS = 40;

function chartGuess(fields: FieldDef[], rows: Rec[], x: string | null): ChartConfig {
	const axis = fields.find((field) => field.id === x);
	if (axis === undefined || !isDated(axis.type)) return {};
	const days = rows
		.map((row) => row.data[axis.id])
		.map((value) => String(value).slice(0, 10))
		.filter(isDay)
		.sort();
	if (days.length === 0) return {};

	const span = (Date.parse(days.at(-1) ?? '') - Date.parse(days[0])) / DAY;
	const bucket = span < BUCKETS ? 'day' : span < BUCKETS * 7 ? 'week' : 'month';
	const money = fields.find((field) => field.type === 'currency');
	const numbers = fields.filter((field) => isNumeric(field.type));

	if (numbers.length === 1) {
		const [only] = numbers;
		const summed = ['number', 'currency', 'duration'].includes(only.type);
		const perDay = new Map<string, number>();
		for (const day of days) perDay.set(day, (perDay.get(day) ?? 0) + 1);
		// Most days, not any day: a second weigh-in must not add two weights up.
		const several = [...perDay.values()].filter((count) => count > 1).length * 2 > perDay.size;
		if (summed && (several || only.type === 'currency')) {
			return { kind: 'bar', agg: 'sum', y: only.id, bucket: 'day' };
		}
		return { kind: 'line', agg: 'avg', y: only.id, bucket: 'day' };
	}
	if (money !== undefined) return { kind: 'bar', agg: 'sum', y: money.id, bucket };
	return { kind: 'bar', agg: 'count', bucket };
}

type Grouping = NonNullable<ChartConfig['goalBy']>;

function groupingOf(fields: FieldDef[], setup: ChartConfig): Grouping {
	const axis = fields.find((field) => field.id === setup.x);
	const agg = setup.agg ?? 'count';
	return {
		x: setup.x ?? null,
		bucket: isDated(axis?.type ?? 'text') ? (setup.bucket ?? 'day') : null,
		agg,
		y: agg === 'count' ? null : (setup.y ?? null)
	};
}

const defined = (config: object): ChartConfig =>
	Object.fromEntries(
		Object.entries(config).filter(([, value]) => value !== undefined && value !== null)
	);

/** The chart a view draws: its own settings over a guess read from the table's rows, its goal only in the grouping it was set for. */
export function chartSetup(fields: FieldDef[], config: ViewConfig, rows: Rec[] = []): ChartConfig {
	const { goal, goalBy, ...own } = config;
	const set = Object.fromEntries(
		Object.entries(own).filter(([, value]) => value !== undefined)
	) as ChartConfig;
	const held = defined(goalBy ?? {});
	const x = chartAxis(fields, set.x ?? held.x);
	const merged = { ...chartGuess(fields, rows, x), ...held, ...set };
	const setup = { ...merged, x, kind: merged.kind ?? 'bar', agg: merged.agg ?? 'count' };
	const grouping = groupingOf(fields, setup);
	const holds =
		goalBy === undefined ||
		(Object.keys(grouping) as (keyof Grouping)[]).every((key) => grouping[key] === goalBy[key]);
	return goal !== undefined && holds ? { ...setup, goal } : setup;
}

/** A chart view's settings once `patch` is picked on it. */
export function chartPatch(
	fields: FieldDef[],
	config: ViewConfig,
	patch: ViewConfig,
	rows: Rec[] = []
): ViewConfig {
	const before = chartSetup(fields, config, rows);
	const next: ViewConfig = { ...config, ...patch };
	// Another axis keeps the calculation, perhaps only guessed until now.
	if (patch.x !== undefined) {
		next.agg ??= before.agg;
		next.y ??= before.y;
	}
	if ('goal' in patch) {
		// With no row the axis is not guessed yet, so a goal holds for whatever the first one brings.
		next.goalBy =
			patch.goal === undefined || rows.length === 0
				? undefined
				: groupingOf(fields, chartSetup(fields, { ...next, goal: undefined }, rows));
	} else if (config.goal !== undefined && config.goalBy === undefined) {
		next.goalBy = groupingOf(fields, before);
	}
	return next;
}

export function createTable(
	ws: Workspace,
	baseId: string,
	name: string,
	fields: FieldSpec[],
	views: (fieldIds: { id: string; type: FieldType }[]) => ViewSpec[]
): { id: string; fieldIds: string[]; viewIds: string[]; changes: Change[] } {
	const id = newId('t');
	const now = wallTime();
	const changes: Change[] = [
		{
			id,
			kind: 'table',
			base: baseId,
			parent: baseId,
			set: { name: name.trim(), order: ws.nextOrder(baseId, 'table'), [CREATED]: now }
		}
	];

	const made = fields.map((spec, order) => {
		const fieldId = newId('f');
		changes.push({
			id: fieldId,
			kind: 'field',
			base: baseId,
			parent: id,
			set: fieldSet(spec, order)
		});
		return { id: fieldId, type: spec.type };
	});

	const viewIds = views(made).map((spec, order) => {
		const viewId = newId('v');
		changes.push({
			id: viewId,
			kind: 'view',
			base: baseId,
			parent: id,
			set: {
				name: spec.name,
				type: spec.type,
				order,
				config: spec.config ?? {},
				[CREATED]: now + order / 1000
			}
		});
		return viewId;
	});

	return { id, fieldIds: made.map((field) => field.id), viewIds, changes };
}

/** Placed last, or at index `at` among the table's fields with the ones after it moved along. */
export function addField(
	ws: Workspace,
	tableId: string,
	spec: FieldSpec,
	at?: number
): { id: string; changes: Change[] } {
	const table = ws.table(tableId);
	if (table === undefined) {
		throw new Error('table not found');
	}

	const id = newId('f');
	const others = ws.fields(tableId).map((field) => field.id);
	const place = at === undefined ? null : Math.max(0, Math.min(at, others.length));
	const moves =
		place === null
			? []
			: others.flatMap((other, index) => {
					const order = index < place ? index : index + 1;
					return ws.live(other)?.data.order === order ? [] : updateRecord(ws, other, { order });
				});

	return {
		id,
		changes: [
			{
				id,
				kind: 'field',
				base: table.base,
				parent: tableId,
				set: fieldSet(spec, place ?? ws.nextOrder(tableId, 'field'))
			},
			...moves
		]
	};
}

export function updateRecord(ws: Workspace, id: string, set: Record<string, Value>): Change[] {
	const rec = ws.live(id);
	if (rec === undefined) {
		throw new Error('item not found');
	}

	return [{ id, kind: rec.kind, base: rec.base, parent: rec.parent, set }];
}

/** Rows and view settings naming a choice by its old spelling, rewritten to the new one. */
export function respellChoices(
	ws: Workspace,
	field: FieldDef,
	renamed: ReadonlyMap<string, string>
): Change[] {
	let found = false;
	const swap = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(swap);
		const next = typeof value === 'string' ? renamed.get(value) : undefined;
		found ||= next !== undefined;
		return next ?? value;
	};
	// A condition on the field, wherever a view keeps one.
	const walk = (node: unknown): unknown => {
		if (Array.isArray(node)) return node.map(walk);
		if (typeof node !== 'object' || node === null) return node;
		const entries = Object.entries(node).map(([key, value]) => [
			key,
			key === 'value' && (node as { field?: unknown }).field === field.id
				? swap(value)
				: walk(value)
		]);
		return Object.fromEntries(entries);
	};
	const rewritten = (id: string, key: string, next: () => unknown): Change[] => {
		found = false;
		const value = next() as Value;
		return found ? updateRecord(ws, id, { [key]: value }) : [];
	};

	return [
		...ws
			.rows(field.table)
			.flatMap((row) => rewritten(row.id, field.id, () => swap(row.data[field.id]))),
		...ws
			.views(field.table)
			.flatMap((view) => rewritten(view.id, 'config', () => walk(view.config)))
	];
}

/** The formula fields and views, as "table: name", whose formula still compares `field` with one of `spellings`. */
export function formulasSaying(
	ws: Workspace,
	field: FieldDef,
	spellings: Iterable<string>
): string[] {
	const literals = [...spellings].map((name) => `'${name.replaceAll("'", "''")}'`);
	const stale = (stored: unknown): boolean =>
		typeof stored === 'string' &&
		stored.includes(`{{${field.id}}}`) &&
		literals.some((literal) => stored.includes(literal));

	return ws
		.reach(ws.table(field.table)?.space ?? field.base)
		.flatMap((table) =>
			[
				...ws.fields(table.id).filter((other) => stale(other.expr)),
				...ws
					.views(table.id)
					.filter(({ config }) =>
						[
							...(config.filters ?? []),
							...(config.colors ?? []).flatMap((rule) => ('when' in rule ? [rule.when] : []))
						].some((condition) => condition.op === 'formula' && stale(condition.value))
					)
			].map((named) => `${table.name}: ${named.name}`)
		);
}

/** Gives each record its place in `ids`, touching only the ones that move. */
export function reorder(ws: Workspace, ids: string[]): Change[] {
	return ids.flatMap((id, order) =>
		ws.live(id)?.data.order === order ? [] : updateRecord(ws, id, { order })
	);
}

/** Shows a table in another space, numbered when its name is taken there: only its record changes, so its rows, links, shares and addresses hold. */
export function moveTable(
	ws: Workspace,
	tableId: string,
	spaceId: string
): { name: string; changes: Change[] } {
	const table = ws.table(tableId);
	if (table === undefined || ws.base(spaceId)?.role !== null)
		throw new Error('no such table or space');
	if (table.space === spaceId) return { name: table.name, changes: [] };
	const name = numberedName(
		ws.tables(spaceId).map((other) => other.name),
		table.name
	);
	const changes = updateRecord(ws, tableId, {
		space: spaceId === table.base ? null : spaceId,
		order: ws.nextOrder(spaceId, 'table'),
		...(name !== table.name && { name })
	});
	return { name, changes };
}

export function deleteRecords(ws: Workspace, ids: string[]): Change[] {
	return ids.flatMap((id) => {
		if (ws.get(id)?.kind !== 'base') return updateRecord(ws, id, { [DELETED]: true });
		const tables = ws.everTables(id);
		// One shown here since its own space was deleted is settled here, to go with this one.
		const settled = tables
			.filter((table) => !isDeleted(table) && spaceOf(table, (at) => ws.get(at)) !== id)
			.flatMap((table) => updateRecord(ws, table.id, { space: table.base === id ? null : id }));
		return [
			...settled,
			...updateRecord(ws, id, { [DELETED]: true, held: tables.map((table) => table.id) })
		];
	});
}

export function shifted(ids: string[], id: string, by: number): string[] {
	const from = ids.indexOf(id);
	const to = from + by;
	if (from < 0 || to < 0 || to >= ids.length) {
		return ids;
	}

	const out = ids.filter((item) => item !== id);
	out.splice(to, 0, id);
	return out;
}

/** Values keyed by field id, coerced to each field's type; unknown and computed fields dropped. */
export function rowValues(
	fields: FieldDef[],
	values: Record<string, unknown>
): Record<string, Value> {
	const out: Record<string, Value> = {};

	for (const field of fields) {
		if (field.type !== 'formula' && field.id in values) {
			out[field.id] = coerce(field, values[field.id]);
		}
	}

	return out;
}

function settleAuto(
	all: FieldDef[],
	rows: Record<string, unknown>[]
): { fields: FieldDef[]; changes: Change[] } {
	const changes: Change[] = [];

	const fields = all.map((field) => {
		const values = field.auto
			? rows
					.map((row) => row[field.id])
					.filter((value) => value !== null && value !== undefined && value !== '')
			: [];
		if (values.length === 0) {
			return field;
		}

		const { type, ...options } = typeOfValues(values);
		changes.push({
			id: field.id,
			kind: 'field',
			base: field.base,
			parent: field.table,
			set: { type, auto: null, ...options }
		});
		return { ...field, type, ...options };
	});

	return { fields, changes };
}

export type RowUpdate = { id: string; values: Record<string, unknown> };

/** Rows changed and added in one step, so a field nobody typed settles on all their values at once. */
export function writeRows(
	ws: Workspace,
	tableId: string,
	updates: RowUpdate[],
	inserts: Record<string, unknown>[],
	now: number = wallTime()
): { ids: string[]; changes: Change[] } {
	const table = ws.table(tableId);
	if (table === undefined) {
		throw new Error('table not found');
	}

	const { fields, changes: settled } = settleAuto(ws.fields(tableId), [
		...updates.map((update) => update.values),
		...inserts
	]);
	const ids: string[] = [];

	const updated = updates.flatMap(({ id, values }) => {
		if (ws.live(id)?.kind !== 'row') {
			throw new Error('row not found');
		}
		return updateRecord(ws, id, rowValues(fields, values));
	});

	const inserted = inserts.map((values, index): Change => {
		const id = newId('r');
		ids.push(id);

		return {
			id,
			kind: 'row',
			base: table.base,
			parent: tableId,
			// Rows inserted together keep their order even within one millisecond.
			set: { ...rowValues(fields, values), [CREATED]: now + index / 1000 }
		};
	});

	return { ids, changes: [...settled, ...updated, ...inserted] };
}

export function insertRows(
	ws: Workspace,
	tableId: string,
	rows: Record<string, unknown>[],
	now: number = wallTime()
): { ids: string[]; changes: Change[] } {
	return writeRows(ws, tableId, [], rows, now);
}

export function updateRow(ws: Workspace, rowId: string, values: Record<string, unknown>): Change[] {
	const rec = ws.live(rowId);
	if (rec === undefined || rec.kind !== 'row') {
		throw new Error('row not found');
	}

	return writeRows(ws, rec.parent, [{ id: rowId, values }], []).changes;
}

export function createView(
	ws: Workspace,
	tableId: string,
	spec: ViewSpec
): { id: string; changes: Change[] } {
	const table = ws.table(tableId);
	if (table === undefined) {
		throw new Error('table not found');
	}

	const id = newId('v');

	return {
		id,
		changes: [
			{
				id,
				kind: 'view',
				base: table.base,
				parent: tableId,
				set: {
					name: spec.name.trim(),
					type: spec.type,
					order: ws.nextOrder(tableId, 'view'),
					config: spec.config ?? {},
					[CREATED]: wallTime()
				}
			}
		]
	};
}
