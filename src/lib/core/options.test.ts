import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import { createBase, createTable, defaultViews, insertRows, type FieldSpec } from './actions.ts';
import { Hlc } from './clock.ts';
import type { Change, Value } from './model.ts';
import { defaultSource, sourceOptions, startValue, valueFor } from './options.ts';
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
	return { ws, table };
}

const choices = (...list: string[]) => list.map((name) => ({ name, color: null }));

function shopping(bought: Value[][] = []) {
	const { ws, table } = workspace();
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
	return { ws, list, log };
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
