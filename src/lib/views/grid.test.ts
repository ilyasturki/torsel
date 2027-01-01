import { MAX_CELL } from '#lib/core/values.ts';
import names from '#lib/i18n/names.ts';
import { localeFormats } from '#lib/client/format.ts';
import { describe, expect, it } from 'vitest';

import {
	addField,
	createBase,
	createTable,
	defaultViews,
	insertRows,
	reorder,
	updateRecord,
	createView
} from '#lib/core/actions.ts';
import { Hlc } from '#lib/core/clock.ts';
import { guessColumns, parseCells, parseCsv, toCsv } from '#lib/core/csv.ts';
import type { Change, FieldDef } from '#lib/core/model.ts';
import { parseNumber } from '#lib/core/values.ts';
import { Workspace } from '#lib/core/workspace.ts';

import {
	cellReader,
	clearChanges,
	columnTotals,
	copyText,
	fillSelection,
	fitWidth,
	gridLayout,
	gridRows,
	groupFieldOf,
	groupRows,
	parseTsv,
	pasteChanges,
	sampleRows,
	shownRows,
	summarize,
	toHtml,
	toTsv,
	viewCells
} from './grid.ts';

function fixture() {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	const commit = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Base');
	commit(base.changes);
	const target = createTable(ws, base.id, 'Exercises', [{ name: 'Name', type: 'text' }], () =>
		defaultViews(names.en)
	);
	commit(target.changes);
	commit(insertRows(ws, target.id, [{ [target.fieldIds[0]]: 'Squat' }]).changes);
	const table = createTable(
		ws,
		base.id,
		'Lifts',
		[
			{ name: 'Note', type: 'text' },
			{ name: 'Kg', type: 'number' },
			{ name: 'Day', type: 'date' },
			{ name: 'Style', type: 'choice', choices: [{ name: 'Strict', color: 'blue' }] },
			{ name: 'Lift', type: 'link', target: target.id },
			{ name: 'Done', type: 'check' },
			{ name: 'Sum', type: 'formula', expr: '1' }
		],
		() => defaultViews(names.en)
	);
	commit(table.changes);
	const [note, kg, day, style, lift, done, sum] = ws.fields(table.id);
	return { ws, commit, tableId: table.id, target, note, kg, day, style, lift, done, sum };
}

describe("a table's rows as its first screen shows them", () => {
	const names_ = (ws: Workspace, rows: { data: Record<string, unknown> }[], id: string) =>
		rows.map((row) => row.data[id]);
	const table = () => {
		const made = fixture();
		const { ws, commit, tableId, note, kg } = made;
		const added = [
			['a', 2],
			['b', 3],
			['c', 1]
		].map(([name, weight]) => ({ [note.id]: name, [kg.id]: weight }));
		commit(insertRows(ws, tableId, added).changes);
		return made;
	};
	const first = (made: ReturnType<typeof table>, type: 'list' | 'grid', config: object) => {
		const view = createView(made.ws, made.tableId, { name: 'First', type, config });
		made.commit(view.changes);
		const others = made.ws.views(made.tableId).map((other) => other.id);
		made.commit(reorder(made.ws, [view.id, ...others.filter((id) => id !== view.id)]));
		return names_(made.ws, shownRows(made.ws, made.tableId, new Map()), made.note.id);
	};

	it('are newest first where it is a list', () => {
		expect(first(table(), 'list', {})).toEqual(['c', 'b', 'a']);
	});

	it('follow the sort of a grid', () => {
		const made = table();
		const sort = [{ field: made.kg.id, dir: 'desc' }];
		expect(first(made, 'grid', { sort })).toEqual(['b', 'a', 'c']);
	});
});

describe('tsv', () => {
	it('keeps blank lines and cells, so a paste lines up by position', () => {
		expect(parseTsv('a\t\tb\n\nc\r\n')).toEqual([['a', '', 'b'], [''], ['c']]);
	});

	it('reads the quoted cells a sheet writes for tabs and line breaks', () => {
		expect(parseTsv('"two\nlines"\t"say ""hi"""')).toEqual([['two\nlines', 'say "hi"']]);
	});

	it('writes what it reads', () => {
		const cells = [
			['plain', 'with\ttab'],
			['two\nlines', 'say "hi"']
		];
		expect(parseTsv(toTsv(cells))).toEqual(cells);
	});
});

describe('html', () => {
	it('writes a table a document pastes, its text escaped', () => {
		expect(
			toHtml([
				['a<b', 'say "hi"'],
				['two\nlines', '&']
			])
		).toBe(
			'<table><tr><td>a&#60;b</td><td>say &#34;hi&#34;</td></tr><tr><td>two<br>lines</td><td>&#38;</td></tr></table>'
		);
	});
});

describe('the calculations of a selection', () => {
	it('counts the filled cells, and calculates the numbers that share one unit', () => {
		const { ws, commit, tableId, note, kg, done } = fixture();
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'a', [kg.id]: 10, [done.id]: true },
				{ [note.id]: 'b', [kg.id]: 25 },
				{ [note.id]: 'c' }
			]).changes
		);
		const rows = ws.rows(tableId);
		expect(summarize(rows, [note, kg, done], new Map())).toEqual({
			cells: 6,
			numbers: { sum: 35, average: 17.5, min: 10, max: 25, field: kg }
		});
		expect(summarize(rows, [note], new Map())).toEqual({ cells: 3, numbers: null });
		const euros: FieldDef = { ...kg, type: 'currency', currency: 'EUR' };
		expect(summarize(rows, [kg, euros], new Map())).toEqual({ cells: 4, numbers: null });
	});

	it('says nothing of empty cells', () => {
		const { ws, commit, tableId, kg } = fixture();
		commit(insertRows(ws, tableId, [{}]).changes);
		expect(summarize(ws.rows(tableId), [kg], new Map())).toBeNull();
	});
});

describe('exporting a view', () => {
	it('quotes what a CSV reader would split on, and reads back as it was', () => {
		const cells = [
			['Note', 'Kg'],
			['a, b', '12.5'],
			['two\nlines', 'say "hi"'],
			['', '']
		];
		const text = toCsv(cells);
		expect(text).toBe('Note,Kg\r\n"a, b",12.5\r\n"two\nlines","say ""hi"""\r\n,\r\n');
		expect(parseCells(text, ',')).toEqual(cells);
	});

	it('writes the shown columns and rows in the view order, numbers with a dot', () => {
		const { ws, commit, tableId, note, kg, day, done, lift, target } = fixture();
		const squat = ws.rows(target.id)[0].id;
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'light', [kg.id]: 1234.5, [day.id]: '2026-10-30', [lift.id]: squat },
				{ [note.id]: 'heavy', [kg.id]: 140, [done.id]: true },
				{ [note.id]: 'skipped' }
			]).changes
		);
		const view = ws.views(tableId).find((item) => item.type === 'grid');
		if (view === undefined) throw new Error('no grid view');
		const config = {
			hidden: [ws.fields(tableId).find((field) => field.name === 'Style')?.id ?? ''],
			sort: [{ field: kg.id, dir: 'desc' as const }],
			filters: [{ field: note.id, op: 'contains' as const, value: 'h' }]
		};
		const computed = new Map([[ws.rows(tableId)[1].id, { [ws.fields(tableId)[6].id]: 2 }]]);

		expect(viewCells(ws, tableId, { ...view, config }, computed)).toEqual([
			['Note', 'Kg', 'Day', 'Lift', 'Done', 'Sum'],
			['light', '1234.5', '2026-10-30', 'Squat', '', ''],
			['heavy', '140', '', '', 'TRUE', '2']
		]);
	});

	it('writes each type so a file import reads it back as that type', () => {
		const { ws, commit, tableId } = fixture();
		const specs = [
			{ name: 'Price', type: 'currency', currency: 'USD' },
			{ name: 'Share', type: 'percent' },
			{ name: 'Rest', type: 'duration', seconds: true },
			{ name: 'Seen', type: 'datetime' },
			{ name: 'Tags', type: 'choices' }
		] as const;
		const [price, share, rest, seen, tags] = specs.map((spec) => {
			const made = addField(ws, tableId, spec);
			commit(made.changes);
			return made.id;
		});
		commit(
			insertRows(ws, tableId, [
				{
					[price]: 12.5,
					[share]: 40,
					[rest]: 90,
					[seen]: '2026-11-03T18:30',
					[tags]: ['Drama', 'Noir']
				},
				{
					[price]: 3,
					[share]: 2.5,
					[rest]: 3600,
					[seen]: '2026-11-04T07:00',
					[tags]: ['Noir', 'Heist']
				},
				{ [tags]: ['Drama'] }
			]).changes
		);
		const view = ws.views(tableId).find((item) => item.type === 'grid');
		if (view === undefined) throw new Error('no grid view');

		const cells = viewCells(ws, tableId, view, new Map());
		const columns = guessColumns(parseCsv(toCsv(cells)), names.en).slice(-5);
		expect(columns.map((column) => column.type)).toEqual([
			'currency',
			'percent',
			'duration',
			'datetime',
			'choices'
		]);
		expect(columns[0].currency).toBe('USD');
		expect(cells[1].slice(-5)).toEqual([
			'12.5 USD',
			'40%',
			'0:01:30',
			'2026-11-03T18:30',
			'Drama, Noir'
		]);
	});
});

describe('copying a cell', () => {
	it('gives a sheet raw values', () => {
		const { ws, kg, day, done, lift, target } = fixture();
		const row = ws.rows(target.id)[0];
		expect(copyText(ws, kg, 1234567.25)).toBe('1234567.25');
		expect(copyText(ws, day, '2026-10-30')).toBe('2026-10-30');
		expect(copyText(ws, done, true)).toBe('TRUE');
		expect(copyText(ws, lift, row.id)).toBe('Squat');
		expect(copyText(ws, kg, null)).toBe('');
	});
});

describe('reading a cell', () => {
	it('reads each type, and refuses what is not one', () => {
		const { ws, note, kg, day, style, lift, done, sum, target } = fixture();
		const read = cellReader(ws, localeFormats('en-GB'));
		expect(read(note, ' spaced ')).toBe(' spaced ');
		expect(read(kg, '1,5')).toBe(1.5);
		expect(read(kg, 'heavy')).toBeUndefined();
		expect(read(day, '30/10/2026')).toBe('2026-10-30');
		expect(read(day, '30/10')).toBe(`${new Date().getFullYear()}-10-30`);
		expect(read(day, 'soon')).toBeUndefined();
		expect(cellReader(ws, localeFormats('en-US'))(day, '10/30/2026')).toBe('2026-10-30');
		expect(cellReader(ws, localeFormats('en-US'))(kg, '2,024')).toBe(2024);
		expect(read(style, 'strict')).toBe('Strict');
		expect(read(style, 'Tempo')).toBe('Tempo');
		expect(read(lift, 'squat')).toBe(ws.rows(target.id)[0].id);
		expect(read(lift, 'Bench')).toBeUndefined();
		expect(read(done, 'TRUE')).toBe(true);
		expect(read(done, 'maybe')).toBeUndefined();
		expect(read(sum, '3')).toBeUndefined();
		expect(read(kg, '  ')).toBeNull();
	});
});

describe('parseNumber', () => {
	it('reads the display text a sheet copies', () => {
		expect(parseNumber('1,234.5')).toBe(1234.5);
		expect(parseNumber('1.234,5')).toBe(1234.5);
		expect(parseNumber('1,234,567')).toBe(1234567);
		expect(parseNumber('1 234,5')).toBe(1234.5);
		expect(parseNumber('12,5')).toBe(12.5);
		expect(parseNumber('1,234')).toBe(1.234);
		expect(parseNumber('1.2.3')).toBeNull();
		expect(parseNumber('1,234,5')).toBeNull();
	});
});

describe('pasting', () => {
	it('overwrites from a cell, adds past the end and counts what does not fit', () => {
		const { ws, commit, tableId, note, kg, style, sum } = fixture();
		commit(insertRows(ws, tableId, [{ [note.id]: 'one' }], 1000).changes);
		const fields = [note, kg, style, sum];

		const paste = pasteChanges(ws, tableId, fields, ws.rows(tableId), { row: 0, col: 0 }, [
			['first', '10', 'Tempo'],
			['second', 'x', 'tempo'],
			['third', '30', '', '99', 'off the edge']
		]);
		commit(paste.changes);

		expect(paste.added).toBe(2);
		expect(paste.skipped).toBe(3);
		expect(paste.rows).toBe(3);
		expect(paste.cols).toBe(4);
		const rows = ws.rows(tableId);
		expect(rows.map((row) => row.data[note.id])).toEqual(['first', 'second', 'third']);
		expect(rows.map((row) => row.data[kg.id] ?? null)).toEqual([10, null, 30]);
		expect(ws.field(style.id)?.choices.map((choice) => choice.name)).toEqual(['Strict', 'Tempo']);
		expect(rows[1].data[style.id]).toBe('Tempo');
	});

	it('skips a choice the field does not list where none can be made', () => {
		const { ws, commit, tableId, style } = fixture();
		commit(insertRows(ws, tableId, [{}, {}]).changes);
		const paste = pasteChanges(
			ws,
			tableId,
			[style],
			ws.rows(tableId),
			{ row: 0, col: 0 },
			[['strict'], ['Tempo']],
			{ locked: new Set(), adds: true, newChoices: false }
		);
		commit(paste.changes);

		expect(paste.skipped).toBe(1);
		expect(ws.rows(tableId).map((row) => row.data[style.id] ?? null)).toEqual(['Strict', null]);
		expect(ws.field(style.id)?.choices.map((choice) => choice.name)).toEqual(['Strict']);
	});

	it('writes nothing for what already holds that value', () => {
		const { ws, commit, tableId, note } = fixture();
		commit(insertRows(ws, tableId, [{ [note.id]: 'same' }]).changes);
		const paste = pasteChanges(ws, tableId, [note], ws.rows(tableId), { row: 0, col: 0 }, [
			['same']
		]);
		expect(paste.changes).toEqual([]);
	});

	it('leaves out a value longer than a cell takes', () => {
		const { ws, tableId, note, kg } = fixture();
		const paste = pasteChanges(ws, tableId, [note, kg], [], { row: 0, col: 0 }, [
			['x'.repeat(MAX_CELL + 1), '10'],
			['x'.repeat(MAX_CELL), '20']
		]);
		expect(paste).toMatchObject({ long: 1, skipped: 1, added: 2 });
	});

	it('keeps locked cells and adds no row where rows come from a source', () => {
		const { ws, commit, tableId, note, kg } = fixture();
		commit(insertRows(ws, tableId, [{ [note.id]: 'one', [kg.id]: 5 }]).changes);
		const paste = pasteChanges(
			ws,
			tableId,
			[note, kg],
			ws.rows(tableId),
			{ row: 0, col: 0 },
			[
				['first', '10'],
				['second', '20']
			],
			{ locked: new Set([note.id]), adds: false }
		);
		commit(paste.changes);

		expect(paste.kept).toBe(3);
		expect(paste.added).toBe(0);
		const rows = ws.rows(tableId);
		expect(rows.map((row) => [row.data[note.id], row.data[kg.id]])).toEqual([['one', 10]]);
	});

	it('skips a blank line past the end instead of adding an empty row', () => {
		const { ws, tableId, note } = fixture();
		const paste = pasteChanges(ws, tableId, [note], [], { row: 0, col: 0 }, [['a'], [''], ['b']]);
		expect(paste.added).toBe(2);
	});

	it('fills a selection from one value only', () => {
		expect(fillSelection([['x']], 2, 2)).toEqual([
			['x', 'x'],
			['x', 'x']
		]);
		expect(fillSelection([['x', 'y']], 2, 2)).toEqual([['x', 'y']]);
		expect(fillSelection([['x']], 1, 1)).toEqual([['x']]);
	});
});

describe('pasting into a field nobody typed', () => {
	function blankField() {
		const { ws, commit, tableId } = fixture();
		const made = addField(ws, tableId, { name: 'Fresh', type: 'text', auto: true });
		commit(made.changes);
		commit(insertRows(ws, tableId, [{}, {}]).changes);
		return { ws, commit, tableId, id: made.id, fields: [ws.field(made.id) as FieldDef] };
	}

	it('settles once, on the whole column', () => {
		const { ws, commit, tableId, id, fields } = blankField();
		const paste = pasteChanges(ws, tableId, fields, ws.rows(tableId), { row: 0, col: 0 }, [
			['heavy'],
			['100']
		]);

		expect(paste.changes.filter((change) => change.id === id)).toHaveLength(1);
		commit(paste.changes);
		expect(ws.field(id)?.type).toBe('text');
		expect(ws.rows(tableId).map((row) => row.data[id])).toEqual(['heavy', '100']);
	});

	it('takes a number when every pasted value is one, past the last row too', () => {
		const { ws, commit, tableId, id, fields } = blankField();
		const paste = pasteChanges(ws, tableId, fields, ws.rows(tableId), { row: 0, col: 0 }, [
			['1'],
			['2,5'],
			['3']
		]);

		expect(paste.added).toBe(1);
		commit(paste.changes);
		expect(ws.field(id)?.type).toBe('number');
		expect(
			ws
				.rows(tableId)
				.map((row) => row.data[id])
				.sort()
		).toEqual([1, 2.5, 3]);
	});
});

describe('clearing', () => {
	it('touches only the cells that hold something, and never a formula', () => {
		const { ws, commit, tableId, note, kg, sum } = fixture();
		commit(insertRows(ws, tableId, [{ [note.id]: 'a' }, {}]).changes);
		const changes = clearChanges(ws, [note, kg, sum], ws.rows(tableId));
		expect(changes).toHaveLength(1);
		expect(changes[0].set).toEqual({ [note.id]: null });
	});
});

describe('the rows a grid shows', () => {
	function numbered() {
		const made = fixture();
		const { ws, commit, tableId, note, kg } = made;
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'b', [kg.id]: 2 },
				{ [note.id]: 'a' },
				{ [note.id]: 'c10', [kg.id]: 10 },
				{ [note.id]: 'c9', [kg.id]: 9 }
			]).changes
		);
		return {
			...made,
			notes: (config: Parameters<typeof gridRows>[2]) =>
				gridRows(ws, tableId, config, new Map()).map((row) => row.data[note.id])
		};
	}

	it('runs oldest first, so a new row lands at the end', () => {
		expect(numbered().notes({})).toEqual(['b', 'a', 'c10', 'c9']);
	});

	it('sorts numbers and text naturally with blanks last either way', () => {
		const { notes, kg, note } = numbered();
		expect(notes({ sort: [{ field: kg.id, dir: 'asc' }] })).toEqual(['b', 'c9', 'c10', 'a']);
		expect(notes({ sort: [{ field: kg.id, dir: 'desc' }] })).toEqual(['c10', 'c9', 'b', 'a']);
		expect(notes({ sort: [{ field: note.id, dir: 'asc' }] })).toEqual(['a', 'b', 'c9', 'c10']);
	});

	it('breaks ties with each next sort key', () => {
		const { ws, commit, tableId, notes, kg, note } = numbered();
		commit(insertRows(ws, tableId, [{ [note.id]: 'a2', [kg.id]: 9 }]).changes);
		expect(
			notes({
				sort: [
					{ field: kg.id, dir: 'desc' },
					{ field: note.id, dir: 'asc' }
				]
			})
		).toEqual(['c10', 'a2', 'c9', 'b', 'a']);
		expect(
			notes({
				sort: [
					{ field: kg.id, dir: 'desc' },
					{ field: note.id, dir: 'desc' }
				]
			})
		).toEqual(['c10', 'c9', 'a2', 'b', 'a']);
	});

	it('ignores a sort or filter on a field that is gone, or a sort of another shape', () => {
		const { notes } = numbered();
		expect(
			notes({
				sort: [{ field: 'f_gone', dir: 'asc' }],
				filters: [{ field: 'f_gone', op: 'contains', value: 'x' }]
			})
		).toEqual(['b', 'a', 'c10', 'c9']);
		expect(
			notes({ sort: { field: 'f_gone', dir: 'asc' } } as unknown as Parameters<typeof notes>[0])
		).toEqual(['b', 'a', 'c10', 'c9']);
	});

	it('filters on what the cell reads as', () => {
		const { notes, note, kg } = numbered();
		expect(notes({ filters: [{ field: note.id, op: 'contains', value: 'C' }] })).toEqual([
			'c10',
			'c9'
		]);
		expect(notes({ filters: [{ field: kg.id, op: 'contains', value: '10' }] })).toEqual(['c10']);
	});

	it('keeps the rows meeting every filter', () => {
		const { notes, note, kg } = numbered();
		expect(
			notes({
				filters: [
					{ field: note.id, op: 'starts', value: 'c' },
					{ field: kg.id, op: 'gt', value: 9.5 }
				]
			})
		).toEqual(['c10']);
	});
});

describe('the totals row', () => {
	it('totals the shown rows as each column reads', () => {
		const { ws, commit, tableId, note, kg, day, done } = fixture();
		const year = new Date().getFullYear();
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'a', [kg.id]: 80, [day.id]: `${year}-10-28`, [done.id]: true },
				{ [note.id]: 'b', [kg.id]: 70.5, [day.id]: `${year}-10-26` },
				{ [note.id]: '', [kg.id]: null, [done.id]: true },
				{ [note.id]: 'd', [kg.id]: 30, [done.id]: false }
			]).changes
		);
		const rows = ws.rows(tableId);
		const fields = ws.fields(tableId);
		const totals = columnTotals(
			rows,
			fields,
			{ [kg.id]: 'sum', [note.id]: 'count', [done.id]: 'checked', [day.id]: 'max' },
			new Map()
		);
		expect(Object.fromEntries(totals)).toEqual({
			[note.id]: '3',
			[kg.id]: '180.5',
			[day.id]: 'Oct 28',
			[done.id]: '50%'
		});
		expect(columnTotals(rows.slice(0, 2), fields, { [kg.id]: 'avg' }, new Map()).get(kg.id)).toBe(
			'75.25'
		);
	});

	it('leaves out a total its field cannot take', () => {
		const { ws, tableId, note } = fixture();
		expect(
			columnTotals(ws.rows(tableId), ws.fields(tableId), { [note.id]: 'sum' }, new Map()).size
		).toBe(0);
	});
});

describe('fitting a column', () => {
	const measure = {
		body: (text: string) => text.length * 7,
		header: (text: string) => text.length * 6
	};

	it('follows the widest value, stays under the ceiling and leaves the header readable', () => {
		const { note, kg, done } = fixture();
		expect(fitWidth(note, ['x'.repeat(20)], measure)).toBe(166);
		expect(fitWidth(note, ['x'.repeat(200)], measure)).toBe(320);
		expect(fitWidth({ ...kg, name: 'A very long header' }, ['1'], measure)).toBe(152);
		expect(fitWidth(done, ['yes'], measure)).toBe(68);
	});

	it('fits every star of a rating and every chip of several choices', () => {
		const { note } = fixture();
		expect(fitWidth({ ...note, type: 'rating', max: 10 }, [''], measure)).toBe(176);
		expect(fitWidth({ ...note, type: 'rating', name: 'A long score header' }, [''], measure)).toBe(
			158
		);
		expect(fitWidth({ ...note, type: 'choices' }, ['Epic, Desert'], measure)).toBe(84 + 32 + 26);
	});

	it('gives an empty column room to type in', () => {
		const { note } = fixture();
		expect(fitWidth(note, ['', ''], measure)).toBe(180);
	});

	it('samples across the whole table', () => {
		const { ws, commit, tableId, note } = fixture();
		commit(
			insertRows(
				ws,
				tableId,
				Array.from({ length: 1000 }, (_, index) => ({ [note.id]: `r${index}` }))
			).changes
		);
		const sample = sampleRows(ws.rows(tableId));
		expect(sample).toHaveLength(200);
		expect(sample[199].data[note.id]).toBe('r995');
	});
});

describe('reorder', () => {
	it('moves only what changes place', () => {
		const { ws, commit, note, kg, day } = fixture();
		const changes = reorder(ws, [note.id, day.id, kg.id]);
		expect(changes.map((change) => change.id)).toEqual([day.id, kg.id]);
		commit(changes);
		expect(
			ws
				.fields(note.table)
				.slice(0, 3)
				.map((field) => field.id)
		).toEqual([note.id, day.id, kg.id]);
	});
});

describe('pasting into a currency column', () => {
	it('refuses an amount in another currency and names the column currency', () => {
		const { ws, commit, tableId } = fixture();
		const made = addField(ws, tableId, { name: 'Price', type: 'currency', currency: 'EUR' });
		commit(made.changes);
		commit(insertRows(ws, tableId, [{ [made.id]: 34 }, {}]).changes);
		const price = ws.field(made.id) as FieldDef;

		const paste = pasteChanges(ws, tableId, [price], ws.rows(tableId), { row: 0, col: 0 }, [
			['$12'],
			['14']
		]);

		expect(paste.foreign).toBe('EUR');
		expect(paste.skipped).toBe(1);
		commit(paste.changes);
		expect(ws.rows(tableId).map((row) => row.data[made.id])).toEqual([34, 14]);
	});

	it('names nothing when every amount is in the column currency', () => {
		const { ws, commit, tableId } = fixture();
		const made = addField(ws, tableId, { name: 'Price', type: 'currency', currency: 'EUR' });
		commit(made.changes);
		const price = ws.field(made.id) as FieldDef;

		const paste = pasteChanges(ws, tableId, [price], [], { row: 0, col: 0 }, [['12 €'], ['3']]);

		expect(paste.foreign).toBeNull();
		expect(paste.skipped).toBe(0);
	});
});

describe('grouping a grid', () => {
	function grouped() {
		const made = fixture();
		const { ws, commit, tableId, note, kg, style, done } = made;
		commit(
			updateRecord(ws, style.id, {
				choices: [
					{ name: 'Strict', color: 'blue' },
					{ name: 'Loose', color: 'green' }
				]
			})
		);
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'a', [style.id]: 'Loose', [kg.id]: 5 },
				{ [note.id]: 'b', [kg.id]: 1 },
				{ [note.id]: 'c', [style.id]: 'Strict', [kg.id]: 3, [done.id]: true },
				{ [note.id]: 'd', [style.id]: 'Loose', [kg.id]: 2 }
			]).changes
		);
		const groups = (config: Parameters<typeof gridRows>[2]) => {
			const field = groupFieldOf(ws, tableId, config);
			if (field === undefined) return null;
			return groupRows(ws, field, gridRows(ws, tableId, config, new Map()), config, new Map()).map(
				(group) => [group.value, group.rows.map((row) => row.data[note.id])]
			);
		};
		return { ...made, groups };
	}

	it('orders choices as the field lists them, blanks last, rows in the view order inside', () => {
		const { groups, style } = grouped();
		expect(groups({ group: style.id })).toEqual([
			['Strict', ['c']],
			['Loose', ['a', 'd']],
			[null, ['b']]
		]);
	});

	it('follows the sort on the group field, and the other keys inside', () => {
		const { groups, style, kg } = grouped();
		expect(
			groups({
				group: style.id,
				sort: [
					{ field: kg.id, dir: 'asc' },
					{ field: style.id, dir: 'desc' }
				]
			})
		).toEqual([
			['Loose', ['d', 'a']],
			['Strict', ['c']],
			[null, ['b']]
		]);
	});

	it('groups a check, and nothing for no field, a gone one or an image', () => {
		const { groups, done } = grouped();
		expect(groups({ group: done.id })).toEqual([
			[true, ['c']],
			[null, ['a', 'b', 'd']]
		]);
		expect(groups({})).toBeNull();
		expect(groups({ group: null })).toBeNull();
		expect(groups({ group: 'f_gone' })).toBeNull();
	});

	it('groups a datetime by its day and a link by its title', () => {
		const { ws, commit, tableId, note, lift, target } = fixture();
		const when = addField(ws, tableId, { name: 'When', type: 'datetime' });
		commit(when.changes);
		const squat = ws.rows(target.id)[0].id;
		commit(
			insertRows(ws, tableId, [
				{ [note.id]: 'late', [when.id]: '2026-11-02T18:00', [lift.id]: squat },
				{ [note.id]: 'early', [when.id]: '2026-11-02T07:00' },
				{ [note.id]: 'before', [when.id]: '2026-11-01T07:00', [lift.id]: squat }
			]).changes
		);
		const by = (id: string) =>
			groupRows(ws, ws.field(id) as FieldDef, ws.rows(tableId), {}, new Map()).map((group) => [
				group.value,
				group.rows.map((row) => row.data[note.id])
			]);
		expect(by(when.id)).toEqual([
			['2026-11-01', ['before']],
			['2026-11-02', ['late', 'early']]
		]);
		expect(by(lift.id)).toEqual([
			[squat, ['late', 'before']],
			[null, ['early']]
		]);
	});
});

describe('the layout of a grouped grid', () => {
	const layout = gridLayout(
		[{ group: 0 }, { row: 0 }, { row: 1 }, { group: 1 }, { row: 2 }],
		true,
		{
			head: 30,
			row: 90
		}
	);

	it('places rows under their headers and the blank row last', () => {
		expect(layout.tops).toEqual([0, 30, 120, 210, 240, 330, 420]);
		expect([0, 1, 2, 3].map(layout.yOf)).toEqual([30, 120, 240, 330]);
		expect(layout.height).toBe(420);
		expect([0, 1, 2, 3].map(layout.revealTop)).toEqual([0, 120, 210, 330]);
	});

	it('finds the row under a point, the next one over a header', () => {
		expect([-5, 0, 29, 30, 119, 120, 215, 300, 400, 9999].map(layout.rowAt)).toEqual([
			-1, 0, 0, 0, 0, 1, 2, 2, 3, 3
		]);
	});

	it('is a plain grid with no groups', () => {
		const plain = gridLayout([{ row: 0 }, { row: 1 }], false, { head: 30, row: 30 });
		expect([0, 1].map(plain.yOf)).toEqual([0, 30]);
		expect([0, 45, 61].map(plain.rowAt)).toEqual([0, 1, 1]);
		expect(gridLayout([], false, { head: 30, row: 30 }).rowAt(10)).toBe(0);
	});
});
