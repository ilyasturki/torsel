import { chartSetup, defaultMatch, entryFields } from './actions.ts';
import { type ChartData, stale } from './chart.ts';
import { blank } from './entry.ts';
import { counterField, doneBy } from './form.ts';
import type { ChartConfig, FieldDef, FilterConfig, Rec, Value } from './model.ts';
import { isDated } from './model.ts';
import { isDay, pad } from './values.ts';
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
	| { kind: 'rating'; field: FieldDef; value: number | null; titleField: FieldDef; title: Value };

export type Read = {
	chart: (config: ChartConfig & FilterConfig) => ChartData | null;
	/** The ids the filters leave, null when there are none. */
	kept: (config: FilterConfig) => readonly string[] | null;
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
	typeof value === 'string' && isDay(value.slice(0, 10)) ? value.slice(0, 10) : '';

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
	const amounts = (): ((row: Rec) => unknown) => {
		if (y?.type !== 'formula') return (row) => row.data[y?.id ?? ''];
		const computed = read.computed();
		return (row) => computed.get(row.id)?.[y.id];
	};

	/** Each day's last number, as typed: two weigh-ins are never averaged. */
	const readings = (): Point[] => {
		if (date === undefined || y === undefined) return [];
		const kept = read.kept(config as ChartConfig & FilterConfig);
		const passes = kept === null ? null : new Set(kept);
		const amountOf = amounts();
		const at = (row: Rec): string => String(row.data[date.id]);
		return [...byDay.keys()].sort().flatMap((day) => {
			const value = (byDay.get(day) ?? [])
				.filter((row) => passes === null || passes.has(row.id))
				.toSorted((a, b) => at(a).localeCompare(at(b)) || createdAt(a) - createdAt(b))
				.map(amountOf)
				.findLast((each) => typeof each === 'number');
			return value === undefined ? [] : [{ day, y: value }];
		});
	};

	const dayFigure = (against: number | null): Figure | null => {
		if (date === undefined || y === undefined) return null;
		const totals = new Map(chart('sum', 'day').map((point) => [point.x, point.y]));
		const day = against !== null || totals.has(read.today) ? read.today : [...totals.keys()].at(-1);
		if (day === undefined || totals.size === 0) return null;
		const parts = (byDay.get(day) ?? [])
			.map(amounts())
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
	// A table that rates stays one: a last row not rated yet drops the figure, not the title.
	const rates = rating !== undefined && rows.some((row) => typeof row.data[rating.id] === 'number');
	if (rates && titleField !== undefined) {
		const row = lastRows.at(-1);
		const rated = row?.data[rating.id];
		const value = typeof rated === 'number' ? rated : null;
		const title = row?.data[titleField.id] ?? null;
		if (value !== null || !blank(title)) {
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
		const form = ws.views(tableId).find((view) => view.type === 'entry');
		const asked = entryFields(fields, form?.config ?? {});
		const match = form?.config.match ?? defaultMatch(asked, rows);
		const counter = counterField(
			asked.filter((field) => !match.includes(field.id)),
			asked.filter((field) => match.slice(match.length > 1 ? 1 : 0).includes(field.id)),
			rows,
			(row) => (date === undefined ? '' : dayOf(row.data[date.id]))
		);
		// Rows planned ahead or skipped are no part of the session done.
		const done = doneBy(asked, rows, counter);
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

	// Rows each under a name of their own are things, and the last one's number says nothing.
	const [lead] = fields;
	const names = rows.map((row) => row.data[lead.id]);
	if (lead.type === 'text' && !names.some(blank) && new Set(names).size === rows.length) {
		return null;
	}

	const history = readings();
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

const addedDay = (row: Rec): string => {
	const at = new Date(createdAt(row));
	return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
};

type LastRow = {
	row: Rec;
	day: string;
	/** The date field `day` was read from. */
	date: FieldDef | undefined;
	/** The rows of `day`'s month. */
	inMonth: number;
};

/** The latest dated row not past `today`; where no row is dated, the one added last. */
export function lastRow(ws: Workspace, tableId: string, today: string): LastRow | null {
	const rows = ws.rows(tableId);
	const date = ws.fields(tableId).find((field) => isDated(field.type));
	const typed = (row: Rec): string => (date === undefined ? '' : dayOf(row.data[date.id]));
	const at = (row: Rec): string => (typed(row) === '' ? '' : String(row.data[date?.id ?? '']));
	const past = rows.filter((row) => typed(row) !== '' && typed(row) <= today);
	const candidates = past.length > 0 ? past : rows.filter((row) => typed(row) === '');
	let last: Rec | undefined;
	for (const row of candidates) {
		if (
			last === undefined ||
			(at(row).localeCompare(at(last)) || createdAt(row) - createdAt(last)) >= 0
		) {
			last = row;
		}
	}
	if (last === undefined) return null;
	const day = typed(last) || addedDay(last);
	const month = day.slice(0, 7);
	const inMonth =
		date === undefined ? rows.length : rows.filter((row) => typed(row).startsWith(month)).length;
	return { row: last, day, date, inMonth };
}
