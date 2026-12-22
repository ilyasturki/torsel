import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows,
	updateRecord
} from './actions.ts';
import { Hlc } from './clock.ts';
import { deletedItems, deletedRows, restoreDeleted, restoreRows } from './deleted.ts';
import type { Change } from './model.ts';
import { DELETED } from './model.ts';
import { DELETED_BY } from './shared.ts';
import { Workspace } from './workspace.ts';

function setup() {
	const ws = new Workspace();
	let now = Date.UTC(2026, 11, 1);
	const hlc = new Hlc('phone', () => now);
	const apply = (changes: Change[]): Change[] =>
		changes.map((change) => ws.stamp(change, hlc.tick()).inverse).toReversed();
	const wait = (ms = 60_000): void => {
		now += ms;
	};
	const table = (base: string, name: string, rows: number) => {
		const made = createTable(ws, base, name, [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		const undo = apply(made.changes);
		const [field] = made.fieldIds;
		apply(
			insertRows(
				ws,
				made.id,
				Array.from({ length: rows }, (_, at) => ({ [field]: `Row ${at}` }))
			).changes
		);
		return { ...made, field, undo };
	};
	const base = (name: string) => {
		const made = createBase(ws, name);
		apply(made.changes);
		return made.id;
	};
	return { ws, apply, wait, table, base };
}

const listed = (ws: Workspace): string[] =>
	deletedItems(ws).map((item) => `${item.kind} ${item.name} ${item.holds}`);

describe('recently deleted', () => {
	it('restores a table with its rows, fields and views, and leaves out what had gone before it', () => {
		const { ws, apply, wait, table, base } = setup();
		const lifts = table(base('Gym'), 'Lifts', 3);
		apply(deleteRecords(ws, [ws.rows(lifts.id)[0].id]));
		wait();
		apply(deleteRecords(ws, [lifts.id]));
		expect(listed(ws)).toEqual(['table Lifts 2']);

		apply(restoreDeleted(ws, lifts.id));

		expect(listed(ws)).toEqual([]);
		expect(ws.rows(lifts.id).map((row) => row.data[lifts.field])).toEqual(['Row 1', 'Row 2']);
		expect(ws.fields(lifts.id)).toHaveLength(1);
		expect(ws.views(lifts.id).length).toBeGreaterThan(0);
	});

	it('restores a table whose creation was undone, its fields and views gone in the same step', () => {
		const { ws, apply, wait, table, base } = setup();
		const lifts = table(base('Gym'), 'Lifts', 1);
		wait();
		apply(lifts.undo);
		expect(ws.fields(lifts.id)).toEqual([]);

		apply(restoreDeleted(ws, lifts.id));

		expect(ws.fields(lifts.id)).toHaveLength(1);
		expect(ws.views(lifts.id).length).toBeGreaterThan(0);
		expect(ws.rows(lifts.id)).toHaveLength(1);
	});

	it('lists a deleted base once with its tables, and restores them all', () => {
		const { ws, apply, wait, table, base } = setup();
		const gym = base('Gym');
		table(gym, 'Lifts', 1);
		table(gym, 'Runs', 1);
		const empty = base('Empty');
		wait();
		apply(deleteRecords(ws, [gym, empty]));
		expect(listed(ws)).toEqual(['base Gym 2']);

		apply(restoreDeleted(ws, gym));

		expect(ws.tables(gym).map(({ name }) => name)).toEqual(['Lifts', 'Runs']);
	});

	it('brings the base back with a table deleted before it', () => {
		const { ws, apply, wait, table, base } = setup();
		const gym = base('Gym');
		const lifts = table(gym, 'Lifts', 1);
		apply(deleteRecords(ws, [lifts.id]));
		wait();
		apply(deleteRecords(ws, [gym]));
		expect(listed(ws)).toEqual(['table Lifts 1']);

		apply(restoreDeleted(ws, lifts.id));

		expect(ws.table(lifts.id)?.name).toBe('Lifts');
		expect(ws.bases()).toHaveLength(1);
	});

	it('numbers a restored table whose name was taken since', () => {
		const { ws, apply, table, base } = setup();
		const gym = base('Gym');
		const old = table(gym, 'Lifts', 1);
		apply(deleteRecords(ws, [old.id]));
		const twin = table(gym, 'lifts', 0);

		apply(restoreDeleted(ws, old.id));
		expect(ws.table(old.id)?.name).toBe('Lifts (2)');

		apply(updateRecord(ws, twin.id, { name: 'Other' }));
		expect(restoreDeleted(ws, old.id)).toEqual([]);
	});
});

describe('rows deleted by a guest', () => {
	it('come back by the step, and the owner’s own deletions are not listed', () => {
		const { ws, apply, wait, table, base } = setup();
		const sets = table(base('Gym'), 'Sets', 4);
		const [first, second, third, own] = ws.rows(sets.id).map((row) => row.id);
		const byGuest = (rows: string[]): void => {
			apply(deleteRecords(ws, rows));
			for (const id of rows) {
				const rec = ws.get(id);
				if (rec === undefined) continue;
				ws.replace({
					...rec,
					data: { ...rec.data, [DELETED_BY]: 'guest@example.com' },
					clocks: { ...rec.clocks, [DELETED_BY]: rec.clocks[DELETED] }
				});
			}
		};
		byGuest([first, second]);
		wait();
		byGuest([third]);
		wait();
		apply(deleteRecords(ws, [own]));

		const steps = deletedRows(ws);
		expect(steps.map(({ by, rows }) => [by, rows.length])).toEqual([
			['guest@example.com', 1],
			['guest@example.com', 2]
		]);

		apply(restoreRows(ws, steps[1].rows));

		expect(ws.rows(sets.id).map((row) => row.data[sets.field])).toEqual(['Row 0', 'Row 1']);
		expect(deletedRows(ws)).toHaveLength(1);
	});
});
