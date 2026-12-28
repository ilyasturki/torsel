import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows,
	type FieldSpec
} from './actions.ts';
import { filteredRows } from '../views/grid.ts';
import { chartData } from './chart.ts';
import { Hlc } from './clock.ts';
import { openEngine } from './engine.ts';
import { lastRow, tableFigure, type Figure } from './figure.ts';
import type { Change, ViewConfig } from './model.ts';
import { materializeTable } from './sql.ts';
import { Workspace } from './workspace.ts';

function workspace(): { ws: Workspace; apply: (changes: Change[]) => void; base: string } {
	const ws = new Workspace();
	const hlc = new Hlc('a');
	const apply = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Poids');
	apply(base.changes);
	return { ws, apply, base: base.id };
}

function table(
	{ ws, apply, base }: ReturnType<typeof workspace>,
	name: string,
	fields: FieldSpec[],
	rows: unknown[][]
): { id: string; fieldIds: string[] } {
	const made = createTable(ws, base, name, fields, () => defaultViews(names.en));
	apply(made.changes);
	apply(
		insertRows(
			ws,
			made.id,
			rows.map((row) => Object.fromEntries(row.map((value, at) => [made.fieldIds[at], value])))
		).changes
	);
	return made;
}

async function figureOf(
	ws: Workspace,
	tableId: string,
	today = '2026-10-28'
): Promise<Figure | null> {
	const engine = await openEngine();
	materializeTable(engine, ws, tableId);
	return tableFigure(ws, tableId, {
		chart: (config) => {
			const only = config.filters && filteredRows(ws, tableId, config, new Map());
			return chartData(engine, ws, tableId, config, only?.map((row) => row.id) ?? null);
		},
		kept: (config) =>
			config.filters ? filteredRows(ws, tableId, config, new Map()).map((row) => row.id) : null,
		computed: () => new Map(),
		today
	});
}

const apply = (at: ReturnType<typeof workspace>, made: { changes: Change[] }): void =>
	at.apply(made.changes);

function chart(
	{ ws, apply }: ReturnType<typeof workspace>,
	tableId: string,
	config: ViewConfig
): void {
	apply(createView(ws, tableId, { name: 'Chart', type: 'chart', config }).changes);
}

describe('last row', () => {
	const fields: FieldSpec[] = [
		{ name: 'Date', type: 'date' },
		{ name: 'kg', type: 'number' }
	];

	it('is the latest one dated up to today, with the rows of its month', () => {
		const at = workspace();
		const { id, fieldIds } = table(at, 'Pesées', fields, [
			['2026-09-30', 90],
			['2026-10-12', 91],
			['2026-10-02', 92],
			['2026-11-05', 93],
			[null, 94]
		]);

		const last = lastRow(at.ws, id, '2026-10-20');
		expect(last).toMatchObject({ day: '2026-10-12', inMonth: 2 });
		expect(last?.row.data[fieldIds[1]]).toBe(91);
	});

	it('is the one added last where no row is dated, counting every row', () => {
		const at = workspace();
		const { id, fieldIds } = table(
			at,
			'Films',
			[{ name: 'Title', type: 'text' }],
			[['Alien'], ['Dune']]
		);

		const last = lastRow(at.ws, id, '2026-10-20');
		expect(last?.row.data[fieldIds[0]]).toBe('Dune');
		expect(last?.inMonth).toBe(2);
	});

	it('is none where every row is still to come', () => {
		const at = workspace();
		const { id } = table(at, 'Pesées', fields, [['2026-11-05', 93]]);

		expect(lastRow(at.ws, id, '2026-10-20')).toBeNull();
	});
});

describe('table figure', () => {
	it('reads one value a day as the last one and its change over 30 days', async () => {
		const at = workspace();
		const weighIns = table(
			at,
			'Pesées',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'kg', type: 'number' }
			],
			[
				['2026-09-01', 92],
				['2026-10-01', 89.8],
				['2026-10-20', 90.1],
				['2026-10-28', 90.7]
			]
		);

		expect(await figureOf(at.ws, weighIns.id)).toMatchObject({
			kind: 'value',
			value: 90.7,
			change: { by: 0.9, since: null }
		});
		expect(lastRow(at.ws, weighIns.id, '2026-10-28')?.day).toBe('2026-10-28');
	});

	it('names the day it compares with when 30 days hold one value only', async () => {
		const at = workspace();
		const sleep = table(
			at,
			'Sommeil',
			[
				{ name: 'Night', type: 'datetime' },
				{ name: 'Slept', type: 'duration' }
			],
			[
				['2026-08-02T23:10', 25200],
				['2026-10-28T23:40', 27000]
			]
		);

		expect(await figureOf(at.ws, sleep.id)).toMatchObject({
			kind: 'value',
			value: 27000,
			change: { by: 1800, since: '2026-08-02' }
		});
		expect(lastRow(at.ws, sleep.id, '2026-10-28')?.day).toBe('2026-10-28');
	});

	const meals: FieldSpec[] = [
		{ name: 'Date', type: 'date' },
		{ name: 'Meal', type: 'text' },
		{ name: 'kcal', type: 'number' }
	];

	it("reads today's total against the goal of a table that sums by day", async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-10-27', 'Soup', 400],
			['2026-10-27', 'Rice', 600],
			['2026-10-28', 'Eggs', 300],
			['2026-10-28', 'Pasta', 700]
		]);
		chart(at, log.id, { agg: 'sum', y: log.fieldIds[2], goal: 2200 });

		const figure = await figureOf(at.ws, log.id);
		expect(figure).toMatchObject({ kind: 'day', total: 1000, goal: 2200, parts: [300, 700] });
		expect(figure?.kind === 'day' && figure.week.map((point) => point.y)).toEqual([
			0, 0, 0, 0, 0, 1000, 1000
		]);
		expect(await figureOf(at.ws, log.id, '2026-10-30')).toMatchObject({
			day: '2026-10-30',
			total: 0,
			parts: []
		});
	});

	it("reads a goal only in its chart's own bucket and calculation", async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-10-28', 'Eggs', 300],
			['2026-10-28', 'Pasta', 700]
		]);
		chart(at, log.id, { agg: 'sum', y: log.fieldIds[2], bucket: 'week', goal: 14000 });
		chart(at, log.id, { agg: 'count', y: log.fieldIds[2], goal: 3 });

		expect(await figureOf(at.ws, log.id)).not.toMatchObject({ goal: expect.any(Number) });

		chart(at, log.id, { agg: 'sum', y: log.fieldIds[2], goal: 2200 });
		expect(await figureOf(at.ws, log.id)).toMatchObject({ total: 1000, goal: 2200 });
	});

	it('reads no goal against today on data that stopped long ago', async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-08-01', 'Soup', 400],
			['2026-08-02', 'Rice', 600]
		]);
		chart(at, log.id, { agg: 'sum', y: log.fieldIds[2], goal: 2200 });

		expect(await figureOf(at.ws, log.id)).toMatchObject({
			day: '2026-08-02',
			total: 600,
			goal: null
		});
	});

	it('reads a goal by the grouping it was set for, as its chart does', async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-10-28', 'Eggs', 300],
			['2026-10-28', 'Pasta', 700]
		]);
		const [date, , kcal] = log.fieldIds;
		const goalBy = { x: date, agg: 'sum' as const, y: kcal };
		chart(at, log.id, { agg: 'sum', y: kcal, goal: 9000, goalBy: { ...goalBy, bucket: 'week' } });

		expect(await figureOf(at.ws, log.id)).not.toMatchObject({ goal: expect.any(Number) });

		chart(at, log.id, { goal: 2200, goalBy: { ...goalBy, bucket: 'day' } });
		expect(await figureOf(at.ws, log.id)).toMatchObject({ total: 1000, goal: 2200 });
	});

	it('reads the last day logged when its chart sums by day with no goal', async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-10-27', 'Soup', 400],
			['2026-10-27', 'Rice', 600]
		]);
		chart(at, log.id, { agg: 'sum', y: log.fieldIds[2] });

		expect(await figureOf(at.ws, log.id, '2026-10-30')).toMatchObject({
			kind: 'day',
			day: '2026-10-27',
			total: 1000,
			goal: null
		});
	});

	it('adds up no number that no chart says to add', async () => {
		const at = workspace();
		const log = table(at, 'Meals', meals, [
			['2026-10-27', 'Soup', 400],
			['2026-10-27', 'Rice', 600]
		]);

		expect(await figureOf(at.ws, log.id, '2026-10-30')).toBeNull();
	});

	it("reads the last session's name and the rows it did, planned ones aside", async () => {
		const at = workspace();
		const sets = table(
			at,
			'Sets',
			[
				{ name: 'Date', type: 'date' },
				{
					name: 'Workout',
					type: 'choice',
					choices: ['Push', 'Pull'].map((name) => ({ name, color: null }))
				},
				{ name: 'Exercise', type: 'text' },
				{ name: 'kg', type: 'number' },
				{ name: 'reps', type: 'number' }
			],
			[
				['2026-10-24', 'Pull', 'Row', 60, 8],
				['2026-10-24', 'Pull', 'Curl', 14, 10],
				['2026-10-26', 'Push', 'Bench', 80, 8],
				['2026-10-26', 'Push', 'Dip', 10, 6],
				['2026-10-26', 'Push', 'Fly', null, null]
			]
		);

		const figure = await figureOf(at.ws, sets.id);
		expect(figure).toMatchObject({ kind: 'session', count: 2 });
		expect(figure?.kind === 'session' && figure.name).toBe('Push');
	});

	it('counts a set logged by a form that hides fields', async () => {
		const at = workspace();
		const sets = table(
			at,
			'Sets',
			[
				{ name: 'Date', type: 'date' },
				{
					name: 'Workout',
					type: 'choice',
					choices: ['Push', 'Pull'].map((name) => ({ name, color: null }))
				},
				{ name: 'Exercise', type: 'text' },
				{ name: 'Set', type: 'number' },
				{ name: 'kg', type: 'number' },
				{ name: 'Side', type: 'text' }
			],
			[
				['2026-10-24', 'Pull', 'Row', 1, 60, 'both'],
				['2026-10-24', 'Pull', 'Row', 2, 60, 'both'],
				['2026-10-26', 'Push', 'Bench', 1, 82, 'both'],
				['2026-10-26', 'Push', 'Bench', 2, 82, 'both'],
				['2026-10-28', 'Push', 'Bench', 1, 85, null]
			]
		);
		const hidden = [sets.fieldIds[5]];
		apply(at, createView(at.ws, sets.id, { name: 'Log', type: 'entry', config: { hidden } }));

		expect(await figureOf(at.ws, sets.id)).toMatchObject({
			kind: 'session',
			name: 'Push',
			count: 1
		});
	});

	it('shows the last weigh-in of a day, not their average', async () => {
		const at = workspace();
		const weighIns = table(
			at,
			'Pesées',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'kg', type: 'number' }
			],
			[
				['2026-10-25', 90],
				['2026-10-26', 90],
				['2026-10-27', 90],
				['2026-10-28', 91],
				['2026-10-28', 89]
			]
		);

		expect(await figureOf(at.ws, weighIns.id)).toMatchObject({ kind: 'value', value: 89 });
	});

	it('keeps the title of a last row with no rating, and no other figure', async () => {
		const at = workspace();
		const shops = table(
			at,
			'Restos',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Seen', type: 'date' },
				{ name: 'Price', type: 'currency' },
				{ name: 'Rating', type: 'rating' }
			],
			[
				['Chez A', '2026-10-02', 9, 3],
				['Chez B', '2026-10-28', 12, null]
			]
		);

		expect(await figureOf(at.ws, shops.id)).toMatchObject({
			kind: 'rating',
			value: null,
			title: 'Chez B'
		});
	});

	it("reads the last row's rating and title", async () => {
		const at = workspace();
		const films = table(
			at,
			'Films',
			[
				{ name: 'Title', type: 'text' },
				{ name: 'Seen', type: 'date' },
				{ name: 'Price', type: 'currency' },
				{ name: 'Rating', type: 'rating' }
			],
			[
				['Dune', '2026-10-28', 12, 4],
				['Alien', '2026-10-02', 9, 3]
			]
		);

		expect(await figureOf(at.ws, films.id)).toMatchObject({
			kind: 'rating',
			value: 4,
			title: 'Dune'
		});
	});

	const money = (kinds: string[]): FieldSpec[] => [
		{ name: 'Date', type: 'date' },
		{ name: 'Amount', type: 'currency' },
		{ name: 'Type', type: 'choice', choices: kinds.map((name) => ({ name, color: null })) }
	];

	it("reads the latest month's total, filtered as the chart that sums it", async () => {
		const at = workspace();
		const spent = table(at, 'Money', money(['Dépense', 'Revenu']), []);
		const [, , type] = at.ws.fields(spent.id);
		const [out, income] = type.choices.map((choice) => choice.name);
		at.apply(
			insertRows(
				at.ws,
				spent.id,
				[
					['2026-09-30', 500, out],
					['2026-10-01', 2000, income],
					['2026-10-02', 800, out],
					['2026-10-09', 12.5, out]
				].map((row) => Object.fromEntries(row.map((value, i) => [spent.fieldIds[i], value])))
			).changes
		);

		expect(await figureOf(at.ws, spent.id)).toMatchObject({
			kind: 'month',
			month: '2026-10',
			total: 2812.5
		});

		chart(at, spent.id, {
			agg: 'sum',
			y: spent.fieldIds[1],
			filters: [{ field: spent.fieldIds[2], op: 'any-of', value: [out] }]
		});
		expect(await figureOf(at.ws, spent.id)).toMatchObject({ total: 812.5 });
	});

	it('reads no last number on a table that names each row: the rows are things, not readings', async () => {
		const at = workspace();
		const plants = table(
			at,
			'Plantes',
			[
				{ name: 'Nom', type: 'text' },
				{ name: 'Arroser tous les (jours)', type: 'number' },
				{ name: 'Arrosée le', type: 'date' }
			],
			[
				['Monstera', 7, '2026-10-20'],
				['Basilic', 2, '2026-10-24']
			]
		);

		expect(await figureOf(at.ws, plants.id)).toBeNull();
		expect(lastRow(at.ws, plants.id, '2026-10-28')?.day).toBe('2026-10-24');
	});

	it('has none rather than a figure without meaning', async () => {
		const at = workspace();
		const shops = table(at, 'Magasins', [{ name: 'Nom', type: 'text' }], [['Biocoop']]);
		const list = table(
			at,
			'Liste',
			[
				{ name: 'Article', type: 'text' },
				{ name: 'Acheté', type: 'check' }
			],
			[['Lait', true]]
		);
		const mangas = table(
			at,
			'Mangas',
			[
				{ name: 'Titre', type: 'text' },
				{ name: 'Chapitre', type: 'number' },
				{ name: 'Note', type: 'rating' }
			],
			[['Berserk', 370, null]]
		);
		const empty = table(at, 'Table 1', [{ name: 'Done', type: 'check' }], []);

		for (const { id } of [shops, list, mangas, empty]) {
			expect(await figureOf(at.ws, id)).toBeNull();
		}
		expect(lastRow(at.ws, empty.id, '2026-10-28')).toBeNull();
		expect(lastRow(at.ws, shops.id, '2026-10-28')?.day).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
	});
});
