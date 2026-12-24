import { describe, expect, it } from 'vitest';

import { chartPatch, chartSetup } from './actions.ts';
import type { ChartData } from './chart.ts';
import {
	axisSpan,
	axisTicks,
	bucketAt,
	bucketIndex,
	change,
	changeRanges,
	figure,
	periodPoints,
	rhythm,
	stale
} from './chart.ts';
import type { FieldDef, FieldType, Rec, Value } from './model.ts';

describe('axis ticks', () => {
	it('starts bars at zero and ends on a round value above the tallest', () => {
		expect(axisTicks(0, 1420)).toEqual([0, 500, 1000, 1500]);
		expect(axisTicks(0, 7)).toEqual([0, 2, 4, 6, 8]);
	});

	it('frames a weigh-in line closely, on round fifths', () => {
		expect(axisTicks(87.9, 88.4)).toEqual([87.8, 88, 88.2, 88.4]);
	});

	it('gives a flat line some room', () => {
		expect(axisTicks(80, 80)).toEqual([79, 79.5, 80, 80.5, 81]);
	});
});

describe('the first guess of a chart', () => {
	const field = (id: string, type: FieldType): FieldDef => ({ id, name: id, type }) as FieldDef;
	const row = (data: Record<string, Value>): Rec => ({ id: JSON.stringify(data), data }) as Rec;

	it('draws a daily measure as a line of its average', () => {
		const fields = [field('day', 'date'), field('kg', 'number'), field('gap', 'formula')];
		const rows = ['2026-11-01', '2026-11-02', '2026-11-04'].map((day) => row({ day, kg: 85 }));
		expect(chartSetup(fields, {}, rows)).toMatchObject({
			x: 'day',
			kind: 'line',
			agg: 'avg',
			y: 'kg',
			bucket: 'day'
		});
	});

	it('sums money', () => {
		const fields = [field('paid', 'date'), field('item', 'text'), field('amount', 'currency')];
		const rows = ['2026-11-01', '2026-11-03', '2026-11-08'].map((paid) => row({ paid }));
		expect(chartSetup(fields, {}, rows)).toMatchObject({ kind: 'bar', agg: 'sum', y: 'amount' });
	});

	it('counts a log of many rows a day, per week over months', () => {
		const fields = [field('date', 'date'), field('reps', 'number'), field('weight', 'number')];
		const rows = ['2026-05-07', '2026-05-07', '2026-10-29'].map((date) => row({ date }));
		expect(chartSetup(fields, {}, rows)).toMatchObject({
			kind: 'bar',
			agg: 'count',
			bucket: 'week'
		});
	});

	it('keeps what the view sets over the guess', () => {
		const fields = [field('day', 'date'), field('kg', 'number')];
		const rows = [row({ day: '2026-11-01' })];
		expect(chartSetup(fields, { kind: 'bar' }, rows)).toMatchObject({ kind: 'bar', agg: 'avg' });
	});

	it('adds up one number logged several times a day', () => {
		const fields = [field('day', 'date'), field('kcal', 'number')];
		const rows = ['01', '01', '02', '02', '02'].map((day, at) =>
			row({ day: `2026-11-${day}`, at })
		);
		expect(chartSetup(fields, {}, rows)).toMatchObject({
			kind: 'bar',
			agg: 'sum',
			y: 'kcal',
			bucket: 'day'
		});
	});

	it('does not add two weights up for one day weighed twice', () => {
		const fields = [field('day', 'date'), field('kg', 'number')];
		const rows = ['01', '01', '02', '03'].map((day, at) => row({ day: `2026-11-${day}`, at }));
		expect(chartSetup(fields, {}, rows)).toMatchObject({ kind: 'line', agg: 'avg' });
	});

	it('never adds ratings up', () => {
		const fields = [field('day', 'date'), field('mark', 'rating')];
		const rows = ['01', '01', '02', '02'].map((day, at) => row({ day: `2026-11-${day}`, at }));
		expect(chartSetup(fields, {}, rows)).toMatchObject({ agg: 'avg' });
	});

	it('takes only a date or a choice as the horizontal axis', () => {
		expect(chartSetup([field('title', 'text'), field('n', 'number')], {}, []).x).toBeNull();
	});

	it('gives a saved axis of another kind way to the date, and keeps it when there is no other', () => {
		const amount = field('amount', 'currency');
		const fields = [field('paid', 'date'), amount];
		const rows = ['01', '03'].map((day) => row({ paid: `2026-11-${day}` }));
		expect(chartSetup(fields, { x: 'amount' }, rows)).toMatchObject({
			x: 'paid',
			agg: 'sum',
			y: 'amount'
		});
		expect(chartSetup([amount], { x: 'amount' }, []).x).toBe('amount');
	});

	it('keeps the calculation and its field on another axis', () => {
		const fields = [field('paid', 'date'), field('kind', 'choice'), field('amount', 'currency')];
		const rows = ['01', '03'].map((day) => row({ paid: `2026-11-${day}` }));
		const next = chartPatch(fields, {}, { x: 'kind' }, rows);
		expect(chartSetup(fields, next, rows)).toMatchObject({ x: 'kind', agg: 'sum', y: 'amount' });
	});

	it('shows a goal only in the grouping it was set for', () => {
		const fields = [field('day', 'date'), field('kind', 'choice'), field('kcal', 'number')];
		const rows = ['01', '01', '02', '02', '02'].map((day, at) =>
			row({ day: `2026-11-${day}`, at })
		);
		const goal = chartPatch(fields, {}, { goal: 2200 }, rows);
		const goalOn = (config: typeof goal) => chartSetup(fields, config, rows).goal;
		expect(goalOn(goal)).toBe(2200);
		for (const patch of [{ bucket: 'week' }, { agg: 'avg' }, { x: 'kind' }] as const) {
			const other = chartPatch(fields, goal, patch, rows);
			expect(goalOn(other)).toBeUndefined();
			const back = chartPatch(fields, other, { bucket: 'day', agg: 'sum', x: 'day' }, rows);
			expect(goalOn(back)).toBe(2200);
		}
		// A goal saved before it kept its grouping takes the one on screen at the first change.
		expect(goalOn({ goal: 90 })).toBe(90);
		expect(goalOn(chartPatch(fields, { goal: 90 }, { bucket: 'month' }, rows))).toBeUndefined();
		expect(chartPatch(fields, goal, { goal: undefined }, rows).goalBy).toBeUndefined();
	});

	it('holds a goal set before the first row once rows arrive', () => {
		const fields = [field('day', 'date'), field('kcal', 'number')];
		const goal = chartPatch(fields, {}, { goal: 2200 }, []);
		const rows = ['01', '02'].map((day) => row({ day: `2026-11-${day}` }));
		expect(chartSetup(fields, goal, rows).goal).toBe(2200);
	});

	it('counts by a choice when the table has no date', () => {
		const fields = [field('title', 'text'), field('status', 'choice')];
		expect(chartSetup(fields, {}, [])).toMatchObject({ x: 'status', agg: 'count' });
	});
});

const data = (points: [string, number][]): ChartData => ({
	points: points.map(([x, y]) => ({ x, y, series: '' })),
	series: [''],
	xName: 'Day',
	yName: 'Kcal',
	agg: 'sum'
});

describe('time on the axis', () => {
	it('numbers buckets so that neighbours differ by one, and names them back', () => {
		for (const [bucket, a, b] of [
			['day', '2026-12-31', '2027-01-01'],
			['week', '2026-12-28', '2027-01-04'],
			['month', '2026-12', '2027-01']
		] as const) {
			expect(bucketIndex(b, bucket) - bucketIndex(a, bucket)).toBe(1);
			expect(bucketAt(bucketIndex(a, bucket), bucket)).toBe(a);
		}
	});

	it('puts every day from Monday to Sunday in the week of that Monday', () => {
		const days = ['21', '22', '23', '24', '25', '26', '27', '28'];
		expect(days.map((day) => bucketAt(bucketIndex(`2026-12-${day}`, 'week'), 'week'))).toEqual([
			...Array.from({ length: 7 }, () => '2026-12-21'),
			'2026-12-28'
		]);
	});

	it('keeps the last months, counted back from today', () => {
		const points = data([
			['2026-08-28', 1],
			['2026-11-22', 2],
			['2026-11-23', 3]
		]).points;
		expect(periodPoints(points, 1, 'day', '2026-12-22').map((p) => p.y)).toEqual([3]);
		expect(periodPoints(points, null, 'day', '2026-12-22')).toHaveLength(3);
		expect(periodPoints(points, 12, 'month', '2026-12-22')).toHaveLength(3);
	});
});

describe('a hole in the data', () => {
	it('is several times the usual step, not every other day', () => {
		expect(rhythm([0, 2, 4, 6, 20])).toBe(6);
		expect(rhythm([0, 1, 2, 3])).toBe(3);
		expect(rhythm([7])).toBe(3);
	});

	it('makes the latest data old', () => {
		const weighed = data([
			['2026-08-24', 1],
			['2026-08-26', 1],
			['2026-08-28', 1]
		]).points;
		expect(stale(weighed, 'day', '2026-09-01')).toBe(false);
		expect(stale(weighed, 'day', '2026-12-22')).toBe(true);
	});

	it('leaves the axis on the chosen period, up to today', () => {
		const points = data([['2026-08-28', 1]]).points;
		const days = (months: number | null) =>
			axisSpan(points, months, 'day', '2026-12-22').map((unit) => bucketAt(unit, 'day'));
		expect(days(1)).toEqual(['2026-11-23', '2026-12-22']);
		expect(days(null)).toEqual(['2026-08-28', '2026-12-22']);
	});
});

describe('a figure against a goal and the period before', () => {
	const sum = { agg: 'sum', bucket: 'day', kind: 'bar', goal: 2200 } as const;

	it('reads today, zero while nothing is logged', () => {
		const logged = data([['2026-12-20', 1800]]);
		expect(figure(logged, sum, true, '2026-12-22')).toEqual({ x: '2026-12-22', y: 0 });
		expect(figure(logged, { ...sum, goal: undefined }, true, '2026-12-22')?.y).toBe(1800);
		expect(figure(logged, { ...sum, agg: 'avg' }, true, '2026-12-22')?.x).toBe('2026-12-20');
	});

	it('keeps an old figure and its date rather than a zero today', () => {
		expect(figure(data([['2026-08-28', 1800]]), sum, true, '2026-12-22')).toEqual({
			x: '2026-08-28',
			y: 1800
		});
	});

	it('does not compare an unfinished day or week of one day with a whole one', () => {
		const asked = () => 2000;
		const today = { x: '2026-12-22', y: 0 };
		expect(change(data([['2026-12-21', 5]]), sum, today, '2026-12-22', asked)).toBeNull();
		const week = { agg: 'sum', bucket: 'week', kind: 'bar' } as const;
		const monday = { x: '2026-12-21', y: 5 };
		expect(change(data([['2026-12-21', 5]]), week, monday, '2026-12-21', asked)).toBeNull();
	});

	it('lists the day ranges its change reads', () => {
		const week = { agg: 'sum', bucket: 'week', kind: 'bar' } as const;
		expect(
			changeRanges(data([['2026-12-21', 5]]), week, true, ['2026-12-22', '2026-12-23'])
		).toEqual([
			['2026-12-14', '2026-12-15'],
			['2026-12-14', '2026-12-16']
		]);
	});

	it('compares a week in progress with the same days of the one before', () => {
		const asked: string[] = [];
		const found = change(
			data([['2026-12-21', 900]]),
			{ agg: 'sum', bucket: 'week', kind: 'bar' },
			{ x: '2026-12-21', y: 900 },
			'2026-12-22',
			(from, to) => (asked.push(from, to), 700)
		);
		expect(asked).toEqual(['2026-12-14', '2026-12-15']);
		expect(found).toMatchObject({ delta: 200, partial: true, current: true });
	});

	it('compares a short month whole', () => {
		const asked: string[] = [];
		change(
			data([['2026-03', 1]]),
			{ agg: 'sum', bucket: 'month', kind: 'bar' },
			{ x: '2026-03', y: 1 },
			'2026-03-31',
			(from, to) => (asked.push(from, to), 1)
		);
		expect(asked).toEqual(['2026-02-01', '2026-02-28']);
	});

	it('reads a weight against the weigh-in before it', () => {
		const found = change(
			data([
				['2026-08-27', 82],
				['2026-12-22', 81.5]
			]),
			{ agg: 'avg', bucket: 'day', kind: 'line' },
			{ x: '2026-12-22', y: 81.5 },
			'2026-12-22',
			() => null
		);
		expect(found).toMatchObject({ delta: -0.5, day: '2026-08-27' });
	});

	it('says nothing when the period before holds nothing', () => {
		expect(
			change(data([['2026-12-22', 5]]), sum, { x: '2026-12-22', y: 5 }, '2026-12-22', () => null)
		).toBeNull();
	});
});
