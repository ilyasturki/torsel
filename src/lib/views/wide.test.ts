import { describe, expect, it } from 'vitest';

import { createBase, createTable, insertRows, type FieldSpec } from '#lib/core/actions.ts';
import { Hlc } from '#lib/core/clock.ts';
import { toStored } from '#lib/core/formula.ts';
import type { Change, FieldDef, Rec, Value } from '#lib/core/model.ts';
import { Workspace } from '#lib/core/workspace.ts';

import {
	blocksOf,
	compared,
	dateLines,
	dateRuns,
	narrowed,
	noChoice,
	wideColumns,
	wideLayout,
	type Read,
	type WideChoice
} from './wide.ts';

const read: Read = (row, field) => row.data[field.id];

function table(specs: FieldSpec[], rows: Value[][]) {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	const commit = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Home');
	commit(base.changes);
	const made = createTable(ws, base.id, 'Table', specs, () => []);
	commit(made.changes);
	commit(
		insertRows(
			ws,
			made.id,
			rows.map((row) => Object.fromEntries(row.map((value, at) => [made.fieldIds[at], value])))
		).changes
	);
	const named = ws.fields(made.id);
	const fields = named.map((field) =>
		field.type === 'formula' ? { ...field, expr: toStored(field.expr ?? '', named) } : field
	);
	const worked = ws.rows(made.id).map((row, at) => ({
		...row,
		data: Object.fromEntries(rows[at].map((value, i) => [made.fieldIds[i], value]))
	}));
	return { fields, rows: worked };
}

type Made = { fields: FieldDef[]; rows: Rec[] };
const names = (made: Made, ids: string[]): string[] =>
	ids.map((id) => made.fields.find((field) => field.id === id)?.name ?? id);

function said(made: Made, worked = true) {
	const layout = wideLayout(made.fields, made.rows, read, worked);
	return {
		same: names(made, layout.same),
		empty: names(made, layout.empty),
		folds: layout.folds.map((fold) => [fold.kind, ...names(made, [fold.lead, ...fold.members])])
	};
}

function shown(made: Made, choice: Partial<WideChoice> = {}, held: string[] = []) {
	const layout = wideLayout(made.fields, made.rows, read);
	const all = { ...noChoice, ...choice };
	const kept = new Set(made.fields.filter((f) => held.includes(f.name)).map((f) => f.id));
	const lines = dateLines(layout, all, [], kept);
	return wideColumns(made.fields, layout, all, kept, lines).map(({ field, fold }) =>
		fold === undefined ? field.name : `${field.name} +${fold.members.length - 1}`
	);
}

const times = <T>(count: number, make: (at: number) => T): T[] =>
	Array.from({ length: count }, (_, at) => make(at));

const day = (at: number): string => `2026-03-${String(1 + at).padStart(2, '0')}`;

const TEXT = (name: string): FieldSpec => ({ name, type: 'text' });
const NUMBER = (name: string): FieldSpec => ({ name, type: 'number' });
const DATE = (name: string): FieldSpec => ({ name, type: 'date' });

describe('said once above the table', () => {
	const stock = (count: number) =>
		table(
			[TEXT('Item'), TEXT('Shelf'), TEXT('Batch'), { name: 'Checked', type: 'check' }],
			times(count, (at) => [`Item ${at}`, 'North', null, false])
		);

	it('takes five rows', () => {
		expect(said(stock(4))).toEqual({ same: [], empty: [], folds: [] });
		expect(said(stock(5))).toMatchObject({ same: ['Shelf'], empty: ['Batch'] });
	});

	it('keeps boxes on their rows, ticked or not', () => {
		expect(shown(stock(5))).toEqual(['Item', 'Checked']);
		const ticked = table(
			[TEXT('Item'), { name: 'Checked', type: 'check' }],
			times(5, (at) => [`Item ${at}`, true])
		);
		expect(shown(ticked)).toEqual(['Item', 'Checked']);
	});

	it('keeps the first column, a long text and a formula that say the same everywhere', () => {
		const made = table(
			[
				TEXT('Item'),
				{ name: 'Notes', type: 'longtext' },
				{ name: 'Sum', type: 'formula', expr: '1' }
			],
			times(5, () => ['Same', 'Fragile', 1])
		);
		expect(said(made)).toEqual({ same: [], empty: [], folds: [] });
	});

	it('calls no formula empty before its values are known', () => {
		const made = table(
			[TEXT('Item'), { name: 'Sum', type: 'formula', expr: '1' }],
			times(5, (at) => [`Item ${at}`, null])
		);
		expect(said(made, false).empty).toEqual([]);
		expect(said(made).empty).toEqual(['Sum']);
	});

	it('comes back for a row that differs, for its total, or when asked for', () => {
		const made = stock(6);
		const layout = wideLayout(made.fields, made.rows, read);
		const shelf = made.fields[1];
		const other = made.rows.map((row, at) =>
			at === 3 ? { ...row, data: { ...row.data, [shelf.id]: 'South' } } : row
		);
		expect(narrowed(layout, made.fields, other, read).same).toEqual([]);
		expect(narrowed(layout, made.fields, made.rows, read)).toBe(layout);
		expect(shown(made, { kept: [shelf.id] })).toEqual(['Item', 'Shelf', 'Checked']);
		expect(shown(made, {}, ['Shelf'])).toEqual(['Item', 'Shelf', 'Checked']);
	});
});

describe('a column that follows another', () => {
	const films = (count: number, values: number, change: (rows: Value[][]) => void = () => {}) => {
		const rows = times(count, (at): Value[] => [
			`Film ${at}`,
			`Director ${at % values}`,
			`Country ${(at % values) % 4}`,
			1950 + (at % values)
		]);
		change(rows);
		return table([TEXT('Film'), TEXT('Director'), TEXT('Country'), NUMBER('Born')], rows);
	};

	it('takes thirty rows', () => {
		expect(said(films(29, 5)).folds).toEqual([]);
		expect(said(films(30, 5)).folds).toEqual([['key', 'Director', 'Director', 'Country']]);
	});

	it('takes three values, each three times on average', () => {
		expect(said(films(30, 2)).folds).toEqual([]);
		expect(said(films(30, 3)).folds).toHaveLength(1);
		expect(said(films(30, 10)).folds).toHaveLength(1);
		expect(said(films(30, 11)).folds).toEqual([]);
	});

	it('takes ten repeats for a number', () => {
		expect(said(films(39, 4)).folds).toEqual([['key', 'Director', 'Director', 'Country']]);
		expect(said(films(40, 4)).folds).toEqual([['key', 'Director', 'Director', 'Country', 'Born']]);
	});

	it('takes a key filled nine times out of ten', () => {
		const without = (count: number) =>
			films(30, 5, (rows) => {
				for (const row of rows.slice(0, count)) row[1] = row[2] = null;
			});
		expect(said(without(3)).folds).toHaveLength(1);
		expect(said(without(4)).folds).toEqual([]);
	});

	it('keeps in sight what a row with no key would otherwise lose', () => {
		const orphan = films(45, 5, (rows) => (rows[44][1] = null));
		expect(said(orphan).folds).toEqual([]);
		expect(shown(orphan)).toEqual(['Film', 'Director', 'Country', 'Born']);

		const made = films(45, 5);
		const layout = wideLayout(made.fields, made.rows, read);
		expect(layout.folds).toHaveLength(1);
		const rows = made.rows.map((row, at) =>
			at === 44 ? { ...row, data: { ...row.data, [made.fields[1].id]: null } } : row
		);
		expect(narrowed(layout, made.fields, rows, read).folds).toEqual([]);
	});

	it('takes a follower at least half filled', () => {
		const half = (values: number) =>
			films(30, 6, (rows) => {
				for (const row of rows) {
					const director = Number(String(row[1]).split(' ')[1]);
					row[2] = director < values ? `Country ${director}` : null;
				}
			});
		expect(said(half(3)).folds).toHaveLength(1);
		expect(said(half(2)).folds).toEqual([]);
	});

	it('bears no exception, and comes back with the first one', () => {
		expect(said(films(45, 5, (rows) => (rows[44][2] = 'Elsewhere'))).folds).toEqual([]);
		const made = films(30, 5);
		const layout = wideLayout(made.fields, made.rows, read);
		const rows = made.rows.map((row, at) =>
			at === 7 ? { ...row, data: { ...row.data, [made.fields[2].id]: 'Elsewhere' } } : row
		);
		expect(narrowed(layout, made.fields, rows, read).folds).toEqual([]);
	});

	it('shows again beside its key', () => {
		const made = films(30, 5);
		expect(shown(made)).toEqual(['Film', 'Director +1', 'Born']);
		expect(shown(made, { open: [made.fields[1].id] })).toEqual([
			'Film',
			'Director',
			'Country',
			'Born'
		]);
		expect(shown(made, { plain: true })).toEqual(['Film', 'Director', 'Country', 'Born']);
	});
});

describe('a computed column', () => {
	const orders = (expr: string) =>
		table(
			[TEXT('Order'), NUMBER('Pieces'), NUMBER('Price'), { name: 'Total', type: 'formula', expr }],
			times(5, (at) => [`C-${at}`, at + 1, 10 + at, (at + 1) * (10 + at)])
		);

	it('joins the two it multiplies', () => {
		const made = orders('Pieces * Price');
		const [fold] = wideLayout(made.fields, made.rows, read).folds;
		expect(names(made, fold.pair ?? [])).toEqual(['Pieces', 'Price']);
		expect(shown(made)).toEqual(['Order', 'Total +2']);
	});

	it('leaves both factors in sight where one stands alone, its product cell being empty', () => {
		const made = orders('Pieces * Price');
		const price = made.fields[2].id;
		const rows = made.rows.map((row, at) =>
			at === 4 ? { ...row, data: { ...row.data, [price]: null, [made.fields[3].id]: null } } : row
		);
		expect(wideLayout(made.fields, rows, read).folds).toEqual([]);
		const layout = wideLayout(made.fields, made.rows, read);
		expect(narrowed(layout, made.fields, rows, read).folds).toEqual([]);
	});

	it('leaves the figures it reads in sight when it is no product', () => {
		const made = orders('Pieces + Price');
		expect(wideLayout(made.fields, made.rows, read).folds).toEqual([]);
		expect(shown(made)).toEqual(['Order', 'Pieces', 'Price', 'Total']);
	});

	it('leaves the first column in its place when it reads it', () => {
		const made = table(
			[NUMBER('Weight'), DATE('Day'), { name: 'Pounds', type: 'formula', expr: 'Weight * 2.2' }],
			times(6, (at) => [70 + at, day(at), 154 + at])
		);
		expect(shown(made)).toEqual(['Weight', 'Day', 'Pounds']);
	});
});

describe('a line per date', () => {
	it('leaves a box on its own row, even ticked all day long', () => {
		const habits = table(
			[TEXT('Habit'), DATE('Day'), { name: 'Done', type: 'check' }, TEXT('Mood')],
			times(42, (at) => {
				const on = Math.floor(at / 6);
				return [`Habit ${at % 6}`, day(on), on < 6, `Mood ${on}`];
			})
		);
		expect(said(habits).folds).toEqual([['date', 'Day', 'Day', 'Mood']]);
		expect(shown(habits)).toContain('Done');
	});

	const log = (dates: string[], perDate: number) =>
		table(
			[TEXT('What'), DATE('Day'), TEXT('Weather')],
			dates.flatMap((date, at) =>
				times(perDate, (n): Value[] => [`Thing ${n}`, date, at % 2 ? 'Rain' : 'Sun'])
			)
		);
	const lined = (made: Made, sorts: { field: string }[] = [], choice: Partial<WideChoice> = {}) => {
		const layout = wideLayout(made.fields, made.rows, read);
		return dateLines(layout, { ...noChoice, ...choice }, sorts, new Set()) !== undefined;
	};

	it('takes five rows a date on average', () => {
		expect(lined(log(times(8, day), 4))).toBe(false);
		expect(lined(log(times(6, day), 5))).toBe(true);
		expect(shown(log(times(8, day), 4))).toEqual(['What', 'Day +1']);
		expect(shown(log(times(6, day), 5))).toEqual(['What']);
	});

	it('gets its lines when it is the first column too', () => {
		const made = table(
			[DATE('Day'), TEXT('What'), TEXT('Weather')],
			times(30, (at) => [day(Math.floor(at / 5)), `Thing ${at % 5}`, at % 10 < 5 ? 'Sun' : 'Rain'])
		);
		expect(lined(made)).toBe(true);
		expect(shown(made)).toEqual(['What']);
	});

	it('takes rows in date order, either way, or sorted by that date', () => {
		const back = log(times(6, day).toReversed(), 5);
		expect(lined(back)).toBe(true);
		const mixed = log([day(0), day(4), day(1), day(3), day(2), day(5)], 5);
		expect(lined(mixed)).toBe(false);
		expect(lined(mixed, [{ field: mixed.fields[1].id }])).toBe(true);
		expect(lined(back, [{ field: back.fields[0].id }])).toBe(false);
	});

	it('gives way to columns when asked', () => {
		const made = log(times(6, day), 5);
		expect(lined(made, [], { open: [made.fields[1].id] })).toBe(false);
		expect(shown(made, { open: [made.fields[1].id] })).toEqual(['What', 'Day', 'Weather']);
	});

	it('starts again at each date', () => {
		const made = log(times(6, day), 5);
		expect(dateRuns(made.rows, made.fields[1], read)).toEqual([0, 5, 10, 15, 20, 25]);
	});
});

it('leaves dates that follow each other, and a link beside a name, as they are', () => {
	const made = table(
		[TEXT('Order'), DATE('Sent'), DATE('Received'), TEXT('Carrier'), { name: 'Page', type: 'url' }],
		times(30, (at) => [
			`C-${at}`,
			day(at % 20),
			day((at % 20) + 1 + (at % 3)),
			`Carrier ${(at * 7) % 11}`,
			`https://example.com/${at}`
		])
	);
	expect(said(made).folds).toEqual([]);
});

it('leaves an ordinary table of six columns as it is', () => {
	const made = table(
		[TEXT('Film'), DATE('Seen'), TEXT('Genre'), NUMBER('Stars'), NUMBER('Minutes'), TEXT('With')],
		times(40, (at) => [
			`Film ${at}`,
			day(at % 28),
			['Drama', 'Comedy', 'Crime'][at % 3],
			(at * 7) % 5,
			80 + ((at * 13) % 50),
			['Ana', 'Lou', null][((at * 5) % 7) % 3]
		])
	);
	expect(said(made)).toEqual({ same: [], empty: [], folds: [] });
	expect(shown(made)).toEqual(made.fields.map((field) => field.name));
});

describe('a row beside its list', () => {
	const made = table(
		[TEXT('Item'), ...times(10, (at) => TEXT(`Note ${at}`)), TEXT('Shelf'), TEXT('Remark')],
		times(30, (at) => [
			`Item ${at % 5}`,
			...times(10, (note) => `${note}-${at % 7}`),
			`Shelf ${at % 5}`,
			null
		])
	);
	const layout = wideLayout(made.fields, made.rows, read);
	const blocks = blocksOf(made.fields, layout);

	it('groups the fields that go together, and never loses one', () => {
		expect(blocks[0].map((field) => field.name)).toEqual(['Item', 'Shelf']);
		expect(blocks.every((block) => block.length <= 10)).toBe(true);
		expect(
			blocks
				.flat()
				.map((field) => field.name)
				.toSorted()
		).toEqual(made.fields.map((field) => field.name).toSorted());
	});

	it('leads compared rows with what tells them apart and says a shared title once', () => {
		const names = (title: string, rows: number[]) => {
			const said = compared(
				made.fields,
				made.fields.find((field) => field.name === title),
				rows.map((at) => made.rows[at]),
				read
			);
			return { lead: said.lead?.name, head: said.head?.name, lines: said.lines.length };
		};
		expect(names('Item', [0, 7])).toEqual({ lead: 'Item', head: undefined, lines: 13 });
		expect(names('Remark', [0, 7])).toEqual({ lead: 'Item', head: 'Remark', lines: 12 });
	});
});
