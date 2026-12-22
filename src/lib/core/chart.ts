import type { ChartConfig, FieldDef } from './model.ts';
import { isDated } from './model.ts';
import type { Engine, SqlValue } from './sql.ts';
import type { Workspace } from './workspace.ts';

export type ChartPoint = { x: string; series: string; y: number };

export type Aggregate = NonNullable<ChartConfig['agg']>;

/** `xName` and `yName` are field names; the view words the calculation. A check field's x reads 1 or 0. */
export type ChartData = {
	points: ChartPoint[];
	xName: string;
	agg: Aggregate;
	yName: string;
	series: string[];
};

function bucketSql(field: FieldDef, bucket: ChartConfig['bucket']): string {
	const column = `t.${field.id}`;

	if (!isDated(field.type)) {
		return field.type === 'check' ? `case ${column} when 1 then 1 else 0 end` : column;
	}

	const day = `substr(${column}, 1, 10)`;
	switch (bucket) {
		case 'week':
			return `date(${day}, '-6 days', 'weekday 1')`;
		case 'month':
			return `substr(${column}, 1, 7)`;
		default:
			return day;
	}
}

/** With `only`, the rows left are those whose ids it holds, bound as a JSON array. */
export function chartQuery(
	ws: Workspace,
	tableId: string,
	config: ChartConfig,
	only = false
): string | null {
	const x = config.x ? ws.field(config.x) : undefined;
	if (x === undefined) {
		return null;
	}

	const agg = config.agg ?? 'count';
	const y = config.y ? ws.field(config.y) : undefined;
	if (agg !== 'count' && y === undefined) {
		return null;
	}

	const color = config.color ? ws.field(config.color) : undefined;
	const xSql = bucketSql(x, config.bucket);
	const series = color === undefined ? "''" : `coalesce(t.${color.id}, '')`;
	const value = agg === 'count' ? 'count(*)' : `${agg}(t.${y?.id})`;

	const kept = only ? ' and t.id in (select value from json_each(?))' : '';
	const grouped = `select ${xSql} as x, ${series} as series, ${value} as y from v_${tableId} t where ${xSql} is not null${kept} group by 1, 2`;

	const rolling = config.rolling ?? null;
	if (
		config.kind === 'line' &&
		rolling !== null &&
		rolling > 1 &&
		isDated(x.type) &&
		(config.bucket ?? 'day') === 'day'
	) {
		return `select x, series, avg(y) over (partition by series order by julianday(x) range between ${rolling - 1} preceding and current row) as y from (${grouped}) order by x`;
	}

	return `${grouped} order by 1`;
}

function niceStep(raw: number): number {
	const power = 10 ** Math.floor(Math.log10(raw));
	const scaled = raw / power;
	return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * power;
}

/** Round values from at or below `low` to at or above `high`, about `count` steps apart. */
export function axisTicks(low: number, high: number, count = 4): number[] {
	const [from, to] = high > low ? [low, high] : [low - 1, low + 1];
	const step = niceStep((to - from) / count);
	const first = Math.floor(from / step);
	const last = Math.ceil(to / step);
	return Array.from({ length: last - first + 1 }, (_, at) =>
		Number(((first + at) * step).toPrecision(12))
	);
}

/** Bars that add up across something other than time lead with their grand total. */
export function totalled(config: ChartConfig, byDate: boolean): boolean {
	return !byDate && config.kind === 'bar' && (config.agg === 'sum' || config.agg === 'count');
}

/** The number a chart leads with: its value at the latest x, else its grand total; `x` is empty for a total. */
export function headline(
	data: ChartData,
	config: ChartConfig,
	byDate: boolean
): { x: string; y: number } | null {
	const last = data.points.at(-1)?.x;
	if (last === undefined) {
		return null;
	}
	const sum = (points: ChartPoint[]): number => points.reduce((total, point) => total + point.y, 0);
	if (totalled(config, byDate)) {
		return { x: '', y: sum(data.points) };
	}
	const latest = data.points.filter((point) => point.x === last);
	return { x: last, y: config.kind === 'bar' ? sum(latest) : (latest.at(-1)?.y ?? 0) };
}

const DAY_MS = 86_400_000;

type Bucket = ChartConfig['bucket'];

const dayNumber = (iso: string): number => Math.round(Date.parse(iso.slice(0, 10)) / DAY_MS);
const isoDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Where a date bucket stands on a time axis: buckets that follow each other differ by one. */
export function bucketIndex(x: string, bucket: Bucket): number {
	if (bucket === 'month') return Number(x.slice(0, 4)) * 12 + Number(x.slice(5, 7)) - 1;
	return bucket === 'week' ? Math.floor(dayNumber(x) / 7) : dayNumber(x);
}

export function bucketAt(index: number, bucket: Bucket): string {
	if (bucket === 'month') {
		const month = String((index % 12) + 1).padStart(2, '0');
		return `${Math.floor(index / 12)}-${month}`;
	}
	// Weeks are named by their Monday, and day 4 of the epoch was one.
	return isoDay(bucket === 'week' ? index * 7 + 4 : index);
}

/** The first and last day of a bucket. */
function bucketDays(index: number, bucket: Bucket): [number, number] {
	if (bucket === 'month') {
		return [
			dayNumber(`${bucketAt(index, bucket)}-01`),
			dayNumber(`${bucketAt(index + 1, bucket)}-01`) - 1
		];
	}
	const first = dayNumber(bucketAt(index, bucket));
	return [first, bucket === 'week' ? first + 6 : first];
}

export const PERIODS = [1, 3, 12] as const;

/** `months` null keeps everything. The window ends today, or at later data. */
export function periodPoints(
	points: ChartPoint[],
	months: number | null,
	bucket: Bucket,
	today: string
): ChartPoint[] {
	if (months === null) return points;
	const last = points.reduce((late, point) => (point.x > late ? point.x : late), '');
	const lastDay = last === '' ? 0 : bucketDays(bucketIndex(last, bucket), bucket)[0];
	const end = new Date(Math.max(dayNumber(today), lastDay) * DAY_MS);
	const month = end.getUTCMonth() - months;
	const length = new Date(Date.UTC(end.getUTCFullYear(), month + 1, 0)).getUTCDate();
	const from =
		Date.UTC(end.getUTCFullYear(), month, Math.min(end.getUTCDate(), length)) / DAY_MS + 1;
	return points.filter((point) => bucketDays(bucketIndex(point.x, bucket), bucket)[1] >= from);
}

/** A total read against a goal is this period's, zero while nothing is logged in it. */
export function figure(
	data: ChartData,
	config: ChartConfig,
	byDate: boolean,
	today: string
): { x: string; y: number } | null {
	const lead = headline(data, config, byDate);
	const flow = config.agg === 'sum' || config.agg === 'count';
	if (lead === null || config.goal === undefined || !byDate || !flow) return lead;
	const x = bucketAt(bucketIndex(today, config.bucket), config.bucket);
	const y = data.points
		.filter((point) => point.x === x)
		.reduce((total, point) => total + point.y, 0);
	return { x, y };
}

export type Change = {
	delta: number;
	/** The day compared with, when it is one. */
	day: string | null;
	bucket: 'day' | 'week' | 'month';
	/** The figure's period is the one today falls in. */
	current: boolean;
	/** Only the days elapsed so far were compared. */
	partial: boolean;
};

/** The figure against the period before it, over as many days. `span` is the calculation over a range of days. */
export function change(
	data: ChartData,
	config: ChartConfig,
	lead: { x: string; y: number },
	today: string,
	span: (from: string, to: string) => number | null
): Change | null {
	const bucket = config.bucket ?? 'day';
	const flow = config.agg === 'sum' || config.agg === 'count';
	if (data.series.length > 1 && (config.kind === 'line' || !flow)) return null;
	const index = bucketIndex(lead.x, bucket);
	const current = index === bucketIndex(today, bucket);

	// A level, such as a weight or a rolling average, is read against the point before it.
	const rolled = config.kind === 'line' && (config.rolling ?? 0) > 1;
	if (bucket === 'day' && (!flow || rolled)) {
		const before = data.points.findLast((point) => point.x < lead.x);
		if (before === undefined) return null;
		return { delta: lead.y - before.y, day: before.x, bucket, current, partial: false };
	}

	const [first, last] = bucketDays(index, bucket);
	const end = current ? Math.min(dayNumber(today), last) : last;
	const partial = end < last;
	const [from, until] = bucketDays(index - 1, bucket);
	const to = partial ? Math.min(from + (end - first), until) : until;
	const before = span(isoDay(from), isoDay(to));
	if (before === null) return null;
	const day = bucket === 'day' ? isoDay(from) : null;
	return { delta: lead.y - before, day, bucket, current, partial };
}

/** The calculation over the rows dated between two days, null without any. */
export function spanValue(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	config: ChartConfig,
	from: string,
	to: string,
	only: readonly string[] | null = null
): number | null {
	const x = config.x ? ws.field(config.x) : undefined;
	if (x === undefined || !isDated(x.type)) return null;
	const agg = config.agg ?? 'count';
	const value = agg === 'count' ? 'count(*)' : `${agg}(t.${config.y})`;
	const kept = only === null ? '' : ' and t.id in (select value from json_each(?))';
	const [row] = engine.all(
		`select ${value} as y, count(*) as n from v_${tableId} t where substr(t.${x.id}, 1, 10) between ? and ?${kept}`,
		only === null ? [from, to] : [from, to, JSON.stringify(only)]
	);
	return Number(row?.n) > 0 && typeof row.y === 'number' ? row.y : null;
}

/** The ids of the rows one x of the chart adds up. */
export function rowsAt(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	config: ChartConfig,
	at: string,
	only: readonly string[] | null = null
): string[] {
	const x = config.x ? ws.field(config.x) : undefined;
	if (x === undefined) return [];
	const kept = only === null ? '' : ' and t.id in (select value from json_each(?))';
	return engine
		.all(
			`select t.id as id from v_${tableId} t where ${bucketSql(x, config.bucket)} = ?${kept}`,
			only === null ? [at] : [at, JSON.stringify(only)]
		)
		.map((row) => String(row.id));
}

export function chartData(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	config: ChartConfig,
	only: readonly string[] | null = null
): ChartData | null {
	const sql = chartQuery(ws, tableId, config, only !== null);
	if (sql === null) {
		return null;
	}

	const rows = engine.all(sql, only === null ? [] : [JSON.stringify(only)]);
	const points: ChartPoint[] = [];
	const series = new Set<string>();

	for (const row of rows) {
		const y = row.y;
		if (typeof y !== 'number') {
			continue;
		}
		const name = String(row.series ?? '');
		series.add(name);
		points.push({ x: String(row.x as SqlValue), series: name, y });
	}

	const x = ws.field(config.x ?? '');
	const y = config.y ? ws.field(config.y) : undefined;
	return {
		points,
		xName: x?.name ?? '',
		agg: config.agg ?? 'count',
		yName: y?.name ?? '',
		series: [...series]
	};
}
