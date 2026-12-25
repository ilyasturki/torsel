import changeWords from '#lib/i18n/changes.ts';
import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	deleteRecords,
	insertRows,
	moveTable,
	updateRecord,
	updateRow
} from './actions.ts';
import { Hlc } from './clock.ts';
import { diffOf, stampAll } from './diff.ts';
import type { Change } from './model.ts';
import type { ThreadAction } from './thread.ts';
import { Workspace } from './workspace.ts';

function movies() {
	const ws = new Workspace();
	const hlc = new Hlc('t');
	let n = 0;
	const act = (summary: string, changes: Change[]): ThreadAction => ({
		id: `a${(n += 1)}`,
		turn: 1,
		summary,
		changes,
		before: stampAll(ws, hlc, changes),
		status: 'applied'
	});
	const base = createBase(ws, 'Movies');
	act('base', base.changes);
	const table = createTable(
		ws,
		base.id,
		'Movies',
		[
			{ name: 'Title', type: 'text' },
			{ name: 'Rating', type: 'number' },
			{ name: 'Notes', type: 'text' }
		],
		() => defaultViews(names.en)
	);
	const made = act('table', table.changes);
	const [title, rating, notes] = table.fieldIds;
	return { ws, act, made, table: { ...table, base: base.id }, title, rating, notes };
}

describe('diffOf', () => {
	it('names the spaces a table moves between, there and back', () => {
		const { ws, act, table } = movies();
		const away = createBase(ws, 'Away');
		act('base', away.changes);
		const edits = (action: ThreadAction) => diffOf(ws, action).edits.map((edit) => edit.lines);

		const there = act('move', moveTable(ws, table.id, away.id).changes);
		expect(edits(there)).toEqual([[{ label: 'space', before: 'Movies', after: 'Away' }]]);
		const back = act('move', moveTable(ws, table.id, table.base).changes);
		expect(edits(back)).toEqual([[{ label: 'space', before: 'Away', after: 'Movies' }]]);
		for (const { labels } of [changeWords.en, changeWords.fr]) expect(labels.space).toBeDefined();
	});

	it('shows a new table with its fields and views', () => {
		const { ws, made } = movies();
		const diff = diffOf(ws, made);
		expect(diff.made.map((item) => `${item.kind} ${item.name}`)).toEqual([
			'table Movies',
			'field Title',
			'field Rating',
			'field Notes',
			'view Grid',
			'view Entry'
		]);
	});

	it('shows added rows by their values, an edit as before and after, a deleted field with what it held', () => {
		const { ws, act, table, title, rating, notes } = movies();
		const inserted = insertRows(ws, table.id, [
			{ [title]: 'Dune: Part Two', [rating]: 8, [notes]: 'with Sara' },
			{ [title]: 'Parasite', [rating]: 9 }
		]);
		const added = act('Add 2 rows to Movies', inserted.changes);
		expect(diffOf(ws, added).tables[0].added.map((row) => [row.title, row.cells.length])).toEqual([
			['Dune: Part Two', 3],
			['Parasite', 2]
		]);

		const parasite = inserted.ids[1];
		const edited = act('Change 1 row in Movies', updateRow(ws, parasite, { [rating]: 10 }));
		const changed = diffOf(ws, edited).tables[0].changed;
		expect(changed).toHaveLength(1);
		expect(changed[0]).toMatchObject({ title: 'Parasite' });
		expect(changed[0].cells.map((cell) => [cell.field.name, cell.before, cell.after])).toEqual([
			['Rating', 9, 10]
		]);

		const gone = act('Delete field "Notes"', deleteRecords(ws, [notes]));
		const field = diffOf(ws, gone).gone[0];
		expect(field).toMatchObject({ kind: 'field', name: 'Notes' });
		expect(field.values.map((row) => [row.title, row.cells[0].before])).toEqual([
			['Dune: Part Two', 'with Sara']
		]);
	});

	it('keeps a deleted row whole, so it can show and come back', () => {
		const { ws, act, table, title } = movies();
		const inserted = insertRows(ws, table.id, [{ [title]: 'Alien' }]);
		act('add', inserted.changes);
		const removed = act('Delete 1 row', deleteRecords(ws, inserted.ids));
		expect(diffOf(ws, removed).tables[0].removed[0]).toMatchObject({ title: 'Alien' });
		expect(removed.before[0].set).toMatchObject({ [title]: 'Alien', _del: null });
	});

	it('gives a chart goal as a number, and not the grouping kept with it', () => {
		const { ws, act, table } = movies();
		const view = createView(ws, table.id, { name: 'Chart', type: 'chart', config: { goal: 2200 } });
		act('add', view.changes);
		const goalBy = { x: null, bucket: null, agg: 'count', y: null } as const;
		const set = act(
			'Change view',
			updateRecord(ws, view.id, { config: { goal: 2000, goalBy: { ...goalBy } } })
		);
		expect(diffOf(ws, set).edits[0].lines).toEqual([
			{ label: 'goal', before: { number: 2200 }, after: { number: 2000 } }
		]);
	});

	it('names the table a form takes its choices from', () => {
		const { ws, act, table, title } = movies();
		const view = createView(ws, table.id, { name: 'Add', type: 'entry', config: {} });
		act('add', view.changes);
		const source = { field: title, table: table.id, name: title };
		const set = act(
			'Change view',
			updateRecord(ws, view.id, { config: { source, daily: [title], keep: true } })
		);
		expect(diffOf(ws, set).edits[0].lines).toEqual([
			{ label: 'source', before: { none: true }, after: 'Movies' },
			{ label: 'daily', before: { none: true }, after: 'Title' },
			{ label: 'keep', before: { none: true }, after: { flag: true } }
		]);
	});

	it('words a renamed field and its new choices', () => {
		const { ws, act, title } = movies();
		const renamed = act(
			'Change field',
			updateRecord(ws, title, { name: 'Film', choices: [{ name: 'x', color: null }] })
		);
		expect(diffOf(ws, renamed).edits[0].lines).toEqual([
			{ label: 'name', before: 'Title', after: 'Film' },
			{ label: 'newChoices', before: '', after: 'x' }
		]);
	});
});

describe('a setting in a card', () => {
	it('words an AI fill, a type and a switch, never an object', () => {
		const { ws, act, table, rating } = movies();
		const [title] = table.fieldIds;
		const fill = { prompt: `IMDb rating of {{${title}}}`, web: true, auto: true, since: 1 };
		const lines = diffOf(
			ws,
			act('x', updateRecord(ws, rating, { fill, type: 'rating', grouping: true }))
		).edits[0].lines;
		expect(lines.map((line) => [line.label, line.after])).toEqual([
			['fill', { fill: { prompt: 'IMDb rating of {Title}', web: true, auto: true } }],
			['type', { word: 'rating' }],
			['grouping', { flag: true }]
		]);
	});
});
