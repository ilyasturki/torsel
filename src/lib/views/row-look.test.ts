import { describe, expect, it } from 'vitest';

import { createBase, createTable, insertRows, type FieldSpec } from '#lib/core/actions.ts';
import { Hlc } from '#lib/core/clock.ts';
import type { Change, Value } from '#lib/core/model.ts';
import { Workspace } from '#lib/core/workspace.ts';

import type { Computed } from './grid.ts';
import { newestFirst, rowLook } from './row-look.ts';

function table(fields: FieldSpec[], rows: Value[][], computed: Value[] = []) {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	const commit = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Home');
	commit(base.changes);
	const made = createTable(ws, base.id, 'Table', fields, () => []);
	commit(made.changes);
	const added = insertRows(
		ws,
		made.id,
		rows.map((row) => Object.fromEntries(row.map((value, at) => [made.fieldIds[at], value])))
	);
	commit(added.changes);
	const formulas = ws.fields(made.id).filter((field) => field.type === 'formula');
	const worked: Computed = new Map(
		ws
			.rows(made.id)
			.map((row, at) => [
				row.id,
				Object.fromEntries(
					formulas.map((field) => [field.id, (computed[at] ?? null) as number | string | null])
				)
			])
	);
	return { fields: ws.fields(made.id), rows: ws.rows(made.id), computed: worked };
}

const look = (made: ReturnType<typeof table>) => {
	const found = rowLook(made.fields, made.rows, made.computed);
	return {
		title: found.title?.name,
		values: found.values.map((field) => field.name),
		pictures: found.pictures.map((field) => field.name)
	};
};

describe('what a phone line says of a row', () => {
	it('keeps the date and the typed numbers that vary, over a counter and a formula', () => {
		const made = table(
			[
				{ name: 'Day', type: 'date' },
				{ name: 'Exercise', type: 'text' },
				{ name: 'Set', type: 'number' },
				{ name: 'Estimate', type: 'formula', expr: '1' },
				{ name: 'Weight', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			[1, 2, 3, 4, 5, 6].map((at) => [
				`2026-01-0${at}`,
				'Squat',
				at % 2,
				null,
				60 + at * 5,
				at % 4
			]),
			[70, 81, 92, 103, 114, 125]
		);
		expect(look(made)).toEqual({
			title: 'Exercise',
			values: ['Day', 'Weight', 'Reps'],
			pictures: []
		});
	});

	it('leaves out long text, links, map addresses and fields rarely written', () => {
		const made = table(
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Notes', type: 'longtext' },
				{ name: 'Site', type: 'url' },
				{ name: 'Map', type: 'formula', expr: '1' },
				{ name: 'Rare', type: 'number' },
				{ name: 'Area', type: 'text' },
				{ name: 'Photo', type: 'image' }
			],
			[1, 2, 3, 4].map((at) => [
				`Place ${at}`,
				'long',
				'https://example.org',
				null,
				at === 1 ? 5 : null,
				'North',
				null
			]),
			[1, 2, 3, 4].map((at) => `https://maps.example.org/${at}`)
		);
		expect(look(made)).toEqual({ title: 'Name', values: ['Area'], pictures: ['Photo'] });
	});

	it('names a row without a text by the choice that tells rows apart', () => {
		const made = table(
			[
				{ name: 'Kind', type: 'choice', choices: [{ name: 'a', color: null }] },
				{ name: 'Shop', type: 'choice', choices: [{ name: 'x', color: null }] },
				{ name: 'Amount', type: 'number' }
			],
			[
				['a', 'x', 1],
				['a', 'y', 2],
				['a', 'z', 3]
			]
		);
		expect(look(made).title).toBe('Shop');
	});

	it('reads newest first by date, else by when the row was added', () => {
		const fields: FieldSpec[] = [
			{ name: 'Name', type: 'text' },
			{ name: 'Day', type: 'date' }
		];
		const names = (made: ReturnType<typeof table>) =>
			newestFirst(made.rows, made.fields, made.computed).map((row) => row.data[made.fields[0].id]);
		const dated = table(fields, [
			['old', '2026-01-01'],
			['new', '2026-03-01'],
			['undated', null],
			['middle', '2026-02-01']
		]);
		expect(names(dated)).toEqual(['new', 'middle', 'old', 'undated']);
		const plain = table([{ name: 'Name', type: 'text' }], [['first'], ['second']]);
		expect(names(plain)).toEqual(['second', 'first']);
	});
});
