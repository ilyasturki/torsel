import { describe, expect, it } from 'vitest';

import { chartData } from './chart.ts';
import { openEngine } from './engine.ts';
import { lastRow, tableFigure } from './figure.ts';
import type { ChartConfig, Kind, Value } from './model.ts';
import { fitsCell, shownConfig } from './shown.ts';
import { materializeTable } from './sql.ts';
import { Workspace } from './workspace.ts';

const CLOCK = '000000001.0000.a';

function dated(days: Value[]): Workspace {
	const ws = new Workspace();
	const put = (id: string, kind: Kind, parent: string, data: Record<string, Value>): void => {
		const clocks = Object.fromEntries(Object.keys(data).map((key) => [key, CLOCK]));
		ws.put({ id, kind, base: 'b_1', parent, data, clocks });
	};
	put('b_1', 'base', '', { name: 'Base' });
	put('t_1', 'table', 'b_1', { name: 'Table' });
	put('f_day', 'field', 't_1', { name: 'Day', type: 'date', order: 1 });
	put('f_kg', 'field', 't_1', { name: 'Kg', type: 'number', order: 2 });
	for (const [at, day] of days.entries()) put(`r_${at}`, 'row', 't_1', { f_day: day, f_kg: at });
	return ws;
}

const BROKEN = ['9999-99-99', 5e15, '2026-02-30', 'soon', ['2026-12-01'], { a: 1 }];

describe('a date no calendar has', () => {
	it.each<ChartConfig>([
		{ kind: 'bar', bucket: 'day', agg: 'sum' },
		{ kind: 'bar', bucket: 'week', agg: 'count' },
		{ kind: 'line', bucket: 'month', agg: 'avg' },
		{ kind: 'line', bucket: 'day', agg: 'avg', rolling: 7 }
	])('is left out of a chart: $kind by $bucket', async (config) => {
		const engine = await openEngine();
		const asked = { x: 'f_day', y: 'f_kg', ...config };
		const [good, both] = [
			['2026-12-01', '2026-12-09'],
			['2026-12-01', '2026-12-09', ...BROKEN]
		].map((days) => {
			const ws = dated(days);
			materializeTable(engine, ws, 't_1');
			return chartData(engine, ws, 't_1', asked)?.points;
		});
		expect(good).toHaveLength(config.bucket === 'month' ? 1 : 2);
		expect(both).toEqual(good);
	});

	it('is no table’s last day, and its home line still draws', () => {
		const ws = dated(['2026-12-01', '2026-12-09', ...BROKEN]);
		expect(lastRow(ws, 't_1', '2026-12-10')?.day).toBe('2026-12-09');
		const read = { chart: () => null, kept: () => null, computed: () => new Map() };
		expect(tableFigure(ws, 't_1', { ...read, today: '2026-12-10' })).toMatchObject({
			kind: 'value',
			history: [
				{ day: '2026-12-01', y: 0 },
				{ day: '2026-12-09', y: 1 }
			]
		});
	});
});

describe('what fits a cell', () => {
	it('is what the app itself writes', () => {
		const written: [string, Value[]][] = [
			['text', ['a', '']],
			['longtext', ['a\nb']],
			['number', [1, -0.5]],
			['rating', [4.5]],
			['duration', [90]],
			['date', ['2026-12-01']],
			['datetime', ['2026-12-01T23:59', '2026-12-01']],
			['choice', ['Push']],
			['choices', [['Push', 'Pull'], []]],
			['check', [true, false]],
			['url', ['https://a.b']]
		];
		for (const [type, values] of written) {
			for (const value of [null, ...values]) expect(fitsCell(type, value), type).toBe(true);
		}
		for (const type of ['link', 'formula', 'nope', undefined]) {
			expect(fitsCell(type, null)).toBe(false);
		}
	});
});

describe('the settings of a view a guest gets', () => {
	it('are the owner’s, untouched, when the app wrote them', () => {
		const config = {
			filters: [
				{ field: 'f_a', op: 'any-of', value: ['x', 'y'] },
				{ field: 'f_b', op: 'between', value: ['past-week', 'today'] },
				{ field: 'f_c', op: 'empty' },
				{ field: null, op: 'formula', value: '{{f_a}} > 1' }
			],
			hidden: ['f_a'],
			sort: [{ field: 'f_a', dir: 'desc' }],
			widths: { f_a: 120 },
			tall: true,
			colors: [
				{ when: { field: 'f_a', op: 'is', value: 'x' }, color: 'red' },
				{ choices: 'f_a' },
				{ scale: 'f_b', color: 'blue' }
			],
			totals: { f_b: 'sum' },
			group: null,
			fields: ['f_a'],
			match: [],
			title: 'f_a',
			show: ['f_b'],
			cover: null,
			kind: 'line',
			x: 'f_d',
			bucket: 'week',
			agg: 'avg',
			y: 'f_b',
			color: null,
			rolling: 7,
			goal: 12,
			goalBy: { x: 'f_d', bucket: 'week', agg: 'avg', y: null }
		};
		expect(shownConfig(config as unknown as Value)).toEqual(config);
	});
});
