import { chartSetup, doneRows } from './actions.ts';
import { type ChartData, stale } from './chart.ts';
import type { ChartConfig, FieldDef, FilterConfig, Rec, TableDef, Value } from './model.ts';
import { isDated } from './model.ts';
import { pad } from './values.ts';
import type { Workspace } from './workspace.ts';
import { createdAt } from './workspace.ts';

export type Point = { day: string; y: number };

export type Figure =
	| {
			kind: 'day';
			field: FieldDef;
			/** The day the total is read on: today when a goal is read against it. */
			day: string;
			total: number;
			goal: number | null;
			/** What each row of that day adds to the total. */
			parts: number[];
			/** The seven days ending today. */
			week: Point[];
	  }
	| {
			kind: 'value';
			field: FieldDef;
			value: number;
			/** Over the last 30 days; `since` names the earlier day instead when those hold no other. */
			change: { by: number; since: string | null } | null;
			history: Point[];
	  }
	| { kind: 'month'; field: FieldDef; month: string; total: number }
	| { kind: 'session'; field: FieldDef; name: Value; count: number }
	| { kind: 'rating'; field: FieldDef; value: number; titleField: FieldDef; title: Value };

export type Read = {
	chart: (config: ChartConfig & FilterConfig) => ChartData | null;
	computed: () => ReadonlyMap<string, Readonly<Record<string, unknown>>>;
	today: string;
};

const SEVERAL_A_DAY = 1.5;

export function shiftDay(day: string, by: number): string {
	const at = new Date(`${day}T00:00:00Z`);
	at.setUTCDate(at.getUTCDate() + by);
	return at.toISOString().slice(0, 10);
}

const dayOf = (value: Value | undefined): string =>
	typeof value === 'string' ? value.slice(0, 10) : '';

const typeOf = (field: FieldDef): string | null =>
	field.type === 'formula' ? (field.result ?? null) : field.type;

const measurable = (field: FieldDef): boolean =>
	['number', 'currency', 'percent', 'duration'].includes(typeOf(field) ?? '');

/** The choice or name a day's rows share, as a workout does: the one that varies most between days. */
function sessionField(fields: FieldDef[], days: Rec[][]): FieldDef | undefined {
	const several = days.filter((rows) => rows.length > 1);
	let best: { field: FieldDef; names: number } | undefined;
	for (const field of fields) {
		if (field.type !== 'choice' && field.type !== 'text') continue;
		const shared = several.filter((rows) => {
			const first = rows[0].data[field.id];
			return Boolean(first) && rows.every((row) => row.data[field.id] === first);
		});
		if (shared.length === 0 || shared.length < several.length * 0.9) continue;
		const names = new Set(shared.map((rows) => rows[0].data[field.id])).size;
		// A text nobody repeats is a title, not the name of a kind of session.
		if (names < 2 || (field.type === 'text' && names === shared.length)) continue;
		if (best === undefined || names > best.names) best = { field, names };
	}
	return best?.field;
}

/** What a table's home line says, read from its fields and rows alone; null when no figure would mean something. */
export function tableFigure(ws: Workspace, tableId: string, read: Read): Figure | null {
	const rows = ws.rows(tableId);
	if (rows.length === 0) return null;

	const fields = ws.fields(tableId);
	const charts = ws
		.views(tableId)
		.filter((view) => view.type === 'chart')
		.map((view) => {
			const setup = chartSetup(fields, view.config, rows);
			return setup.goal === undefined ? { ...view.config, goal: undefined } : setup;
		});
	const config =
		charts.find(
			(each) => each.goal !== undefined && each.agg === 'sum' && (each.bucket ?? 'day') === 'day'
		) ??
		charts.find((each) => each.agg === 'sum') ??
		charts[0] ??
		{};
	const date =
		fields.find((field) => field.id === config.x && isDated(field.type)) ??
		fields.find((field) => isDated(field.type));

	const byDay = new Map<string, Rec[]>();
	if (date !== undefined) {
		for (const row of rows) {
			const day = dayOf(row.data[date.id]);
			if (day === '') continue;
			const held = byDay.get(day);
			if (held === undefined) byDay.set(day, [row]);
			else held.push(row);
		}
	}
	const lastDay = [...byDay.keys()].sort().at(-1);
	const lastRows = (lastDay === undefined ? undefined : byDay.get(lastDay)) ?? rows;
	const dated = [...byDay.values()].reduce((count, held) => count + held.length, 0);
	const several = dated >= byDay.size * SEVERAL_A_DAY;

	const numbers = fields.filter(measurable);
	const y =
		numbers.find((field) => field.id === config.y) ??
		numbers.find((field) => typeOf(field) === 'currency') ??
		(numbers.length === 1 ? numbers[0] : undefined);
	const money = y !== undefined && typeOf(y) === 'currency';
	const set = config.agg;
	const adds =
		(y === undefined || typeOf(y) !== 'percent') &&
		(set === undefined || set === 'sum' || set === 'count');
	const daily = (config.bucket ?? 'day') === 'day';
	const goal = typeof config.goal === 'number' && config.goal > 0 ? config.goal : null;

	const chart = (agg: 'sum' | 'avg', bucket: 'day' | 'month', settings = config) =>
		date === undefined || y === undefined
			? []
			: (read.chart({
					...settings,
					kind: 'bar',
					x: date.id,
					y: y.id,
					agg,
					bucket,
					color: null,
					rolling: null
				})?.points ?? []);
	const series = (agg: 'sum' | 'avg'): Point[] =>
		chart(agg, 'day').map((point) => ({ day: point.x, y: point.y }));

	const dayFigure = (against: number | null): Figure | null => {
		if (date === undefined || y === undefined) return null;
		const totals = new Map(series('sum').map((point) => [point.day, point.y]));
		const day = against !== null || totals.has(read.today) ? read.today : [...totals.keys()].at(-1);
		if (day === undefined || totals.size === 0) return null;
		const computed = y.type === 'formula' ? read.computed() : null;
		const parts = (byDay.get(day) ?? [])
			.map((row) => (computed === null ? row.data[y.id] : computed.get(row.id)?.[y.id]))
			.filter((value) => typeof value === 'number');
		return {
			kind: 'day',
			field: y,
			day,
			total: totals.get(day) ?? 0,
			goal: against,
			parts,
			week: Array.from({ length: 7 }, (_, at) => {
				const on = shiftDay(read.today, at - 6);
				return { day: on, y: totals.get(on) ?? 0 };
			})
		};
	};

	if (goal !== null && daily && adds && set === 'sum') {
		if (!stale(chart('sum', 'day'), 'day', read.today)) return dayFigure(goal);
	}

	const rating = fields.find((field) => field.type === 'rating');
	const titleField = ws.primaryField(tableId);
	if (rating !== undefined && titleField !== undefined) {
		const row = lastRows.at(-1);
		const value = row?.data[rating.id];
		if (typeof value === 'number') {
			const title = row?.data[titleField.id] ?? null;
			return { kind: 'rating', field: rating, value, titleField, title };
		}
	}

	if (y !== undefined && money && adds) {
		// Only a chart that sums has a say in what the total leaves out.
		const points = chart('sum', 'month', set === 'sum' ? config : {});
		const month = points.at(-1)?.x;
		if (month === undefined) return null;
		const total = points.reduce((sum, point) => (point.x === month ? sum + point.y : sum), 0);
		return { kind: 'month', field: y, month: month.slice(0, 7), total: Number(total.toFixed(2)) };
	}

	if (several) {
		// Rows planned ahead or skipped are no part of the session done.
		const done = doneRows(fields, rows);
		const last = [...byDay.keys()]
			.sort()
			.reverse()
			.map((day) => (byDay.get(day) ?? []).filter(done))
			.find((held) => held.length > 0);
		const field = sessionField(fields, [...byDay.values()]);
		const name = field === undefined ? null : (last?.[0].data[field.id] ?? null);
		if (last !== undefined && field !== undefined && name !== null && name !== '') {
			return { kind: 'session', field, name, count: last.length };
		}
	}

	if (adds && set === 'sum' && daily) return dayFigure(null);
	if (several) return null;

	const history = series('avg');
	const last = history.at(-1);
	if (y === undefined || last === undefined) return null;
	const from = shiftDay(last.day, -30);
	const first = history.find((point) => point.day >= from) ?? last;
	const alone = first.day === last.day;
	const before = alone ? history.at(-2) : first;
	return {
		kind: 'value',
		field: y,
		value: last.y,
		change:
			before === undefined
				? null
				: { by: Number((last.y - before.y).toFixed(2)), since: alone ? before.day : null },
		history
	};
}

/** The newest day a table holds: the latest value of its first date field, else the day its newest row was added. */
export function lastEntry(ws: Workspace, tableId: string): string | null {
	const date = ws.fields(tableId).find((field) => isDated(field.type));
	let latest = '';
	if (date !== undefined) {
		for (const row of ws.rows(tableId)) {
			const day = dayOf(row.data[date.id]);
			if (day > latest) latest = day;
		}
	}
	if (latest !== '') {
		return latest;
	}

	const added = lastAdded(ws, tableId);
	if (added === 0) {
		return null;
	}
	const day = new Date(added);
	return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

const lastAdded = (ws: Workspace, tableId: string): number =>
	ws.rows(tableId).reduce((latest, row) => Math.max(latest, createdAt(row)), 0);

/** A base's tables, the last logged first: by their newest day, then by when a row was last added. */
export function lastLogged(ws: Workspace, baseId: string): (TableDef & { last: string | null })[] {
	return ws
		.tables(baseId)
		.map((table) => ({
			...table,
			last: lastEntry(ws, table.id),
			added: lastAdded(ws, table.id)
		}))
		.toSorted((a, b) => (b.last ?? '').localeCompare(a.last ?? '') || b.added - a.added);
}
