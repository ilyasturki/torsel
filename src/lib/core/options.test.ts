import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows,
	type FieldSpec
} from './actions.ts';
import { Hlc } from './clock.ts';
import type { Change, Value } from './model.ts';
import {
	bestSource,
	defaultSource,
	repeatsRows,
	sourceOptions,
	startValue,
	valueFor
} from './options.ts';
import { Workspace } from './workspace.ts';

function workspace() {
	const ws = new Workspace();
	const hlc = new Hlc('a');
	const apply = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Home');
	apply(base.changes);
	const table = (name: string, fields: FieldSpec[], rows: Value[][]) => {
		const made = createTable(ws, base.id, name, fields, () => defaultViews(names.en));
		apply(made.changes);
		apply(
			insertRows(
				ws,
				made.id,
				rows.map((row) => Object.fromEntries(row.map((v, at) => [made.fieldIds[at], v])))
			).changes
		);
		return made;
	};
	return { ws, table, apply };
}

const choices = (...list: string[]) => list.map((name) => ({ name, color: null }));

function shopping(bought: Value[][] = []) {
	const { ws, table, apply } = workspace();
	const list = table(
		'Items',
		[
			{ name: 'Item', type: 'text' },
			{ name: 'Shop', type: 'choice', choices: choices('Market', 'Bakery') },
			{ name: 'Quantitys', type: 'number' },
			{ name: 'Price', type: 'text' }
		],
		[
			['Milk', 'Market', 2, '1,20 a litre'],
			['Bread', 'Bakery', null, ''],
			['milk', 'Market', 5, ''],
			['Eggs', 'Market', null, '3-4']
		]
	);
	const log = table(
		'Buys',
		[
			{ name: 'Item', type: 'choice', choices: [] },
			{ name: 'Shop', type: 'choice', choices: choices('Market') },
			{ name: 'Quantity', type: 'number' },
			{ name: 'Price', type: 'number' }
		],
		bought
	);
	return { ws, list, log, apply };
}

describe('the options a source offers', () => {
	it('are the rows within the scope, in their order, one per name', () => {
		const { ws, list, log } = shopping();
		const source = defaultSource(ws, ws.field(log.fieldIds[0])!, list.id)!;
		expect(sourceOptions(ws, source, 'Market').map((o) => [o.name, o.planned])).toEqual([
			['Milk', 1],
			['Eggs', 1]
		]);
		expect(sourceOptions(ws, source, 'bakery').map((o) => o.name)).toEqual(['Bread']);
		expect(sourceOptions(ws, source, '')).toEqual([]);
	});

	it('plan as many rows as the count column says, one where it says none', () => {
		// Quantity numbers each day's buys of an item, so it counts rather than starts.
		const { ws, list, log } = shopping(
			['Milk', 'Eggs'].flatMap((item) => [1, 2].map((at) => [item, 'Market', at]))
		);
		const source = defaultSource(ws, ws.field(log.fieldIds[0])!, list.id)!;
		expect(source.count).toBe(list.fieldIds[2]);
		expect(source.starts?.map((start) => start.field)).toEqual([log.fieldIds[3]]);
		expect(sourceOptions(ws, source, 'Market').map((o) => o.planned)).toEqual([2, 1]);
	});

	it('are all there once the field that narrowed them is gone', () => {
		const { ws, list, log, apply } = shopping();
		const source = defaultSource(ws, ws.field(log.fieldIds[0])!, list.id)!;
		apply(deleteRecords(ws, [log.fieldIds[1]]));
		expect(sourceOptions(ws, source, '').map((o) => o.name)).toEqual(['Milk', 'Bread', 'Eggs']);
	});

	it('are matched up by the names of the fields', () => {
		const { ws, list, log } = shopping();
		expect(defaultSource(ws, ws.field(log.fieldIds[0])!, list.id)).toEqual({
			field: log.fieldIds[0],
			table: list.id,
			name: list.fieldIds[0],
			where: { field: list.fieldIds[1], equals: log.fieldIds[1] },
			starts: [
				{ field: log.fieldIds[2], from: list.fieldIds[2] },
				{ field: log.fieldIds[3], from: list.fieldIds[3] }
			]
		});
	});
});

describe('a starting value', () => {
	const { ws, list, log } = shopping();
	const number = ws.field(log.fieldIds[3])!;
	const text = ws.field(list.fieldIds[3])!;

	it.each([
		['6-10', 6],
		['1,20 a litre', 1.2],
		[12, 12],
		['', null],
		['a few', null],
		[undefined, null]
	])('reads %j as %j', (value, expected) => {
		expect(startValue(ws, number, text, value)).toBe(expected);
	});
});

describe('the value an option stands for', () => {
	it('is the linked row with that title, none when there is no such row', () => {
		const { ws, table } = workspace();
		const tasks = table('Tasks', [{ name: 'Task', type: 'text' }], [['Paint']]);
		const link = { ...ws.field(tasks.fieldIds[0])!, type: 'link' as const, target: tasks.id };
		expect(valueFor(ws, link, 'paint')).toBe(ws.rows(tasks.id)[0].id);
		expect(valueFor(ws, link, 'Sand')).toBeNull();
	});
});

it('an option spelled otherwise is the choice that exists', () => {
	const { ws, log } = shopping();
	const shop = ws.field(log.fieldIds[1])!;
	expect(valueFor(ws, shop, 'MARKET')).toBe('Market');
	expect(valueFor(ws, shop, 'Bakery')).toBe('Bakery');
});

it('the table proposed is the one that holds the values, and the field that names them', () => {
	const { ws, table } = workspace();
	const films = table('Films', [{ name: 'Item', type: 'text' }], [['Alien']]);
	const stock = table(
		'Stock',
		[
			{ name: 'Ref', type: 'text' },
			{ name: 'Label', type: 'text' }
		],
		[['a1', 'Crème']]
	);
	const buys = table('Buys', [{ name: 'Item', type: 'choice', choices: choices('creme') }], []);
	const item = ws.field(buys.fieldIds[0])!;
	expect(bestSource(ws, item, [films.id, stock.id])).toBe(stock.id);
	expect(defaultSource(ws, item, stock.id)?.name).toBe(stock.fieldIds[1]);
});

describe('a form that repeats rows', () => {
	const day: FieldSpec = { name: 'Date', type: 'date' };
	const kind: FieldSpec = { name: 'Kind', type: 'choice', choices: choices('A', 'B') };
	const amount: FieldSpec = { name: 'Amount', type: 'number' };
	const repeats = (fields: FieldSpec[], rows: Value[][]) => {
		const { ws, table } = workspace();
		return repeatsRows(ws, table('Log', fields, rows).id, {});
	};

	it.each([
		[
			'one row a day',
			[day, amount],
			[
				['2026-01-04', 1],
				['2026-01-05', 2]
			],
			false
		],
		[
			'one row a day for each key',
			[day, kind, amount],
			[
				['2026-01-04', 'A', 1],
				['2026-01-04', 'B', 1],
				['2026-01-05', 'A', 2]
			],
			false
		],
		[
			'two rows of a key on one day only',
			[day, kind, amount],
			[
				['2026-01-04', 'A', 1],
				['2026-01-04', 'A', 1],
				['2026-01-05', 'A', 2]
			],
			false
		],
		[
			'several rows of a key most days',
			[day, kind, amount],
			[
				['2026-01-04', 'A', 1],
				['2026-01-04', 'A', 1],
				['2026-01-05', 'A', 2],
				['2026-01-05', 'A', 2]
			],
			true
		],
		['no rows', [day, kind, amount], [], false]
	] as [string, FieldSpec[], Value[][], boolean][])('%s', (_, fields, rows, expected) => {
		expect(repeats(fields, rows)).toBe(expected);
	});
});
