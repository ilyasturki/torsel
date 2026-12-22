import { describe, expect, it } from 'vitest';

import { chartSetup } from './actions.ts';
import type { ChartData } from './chart.ts';
import { axisTicks, bucketAt, bucketIndex, change, figure, periodPoints } from './chart.ts';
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

describe('a figure against a goal and the period before', () => {
	const sum = { agg: 'sum', bucket: 'day', kind: 'bar', goal: 2200 } as const;

	it('reads today, zero while nothing is logged', () => {
		const logged = data([['2026-12-20', 1800]]);
		expect(figure(logged, sum, true, '2026-12-22')).toEqual({ x: '2026-12-22', y: 0 });
		expect(figure(logged, { ...sum, goal: undefined }, true, '2026-12-22')?.y).toBe(1800);
		expect(figure(logged, { ...sum, agg: 'avg' }, true, '2026-12-22')?.x).toBe('2026-12-20');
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
