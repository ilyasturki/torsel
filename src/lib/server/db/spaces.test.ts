import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows,
	moveTable,
	updateRecord
} from '../../core/actions.ts';
import { Hlc } from '../../core/clock.ts';
import { deletedItems, restoreDeleted } from '../../core/deleted.ts';
import type { Change, Rec } from '../../core/model.ts';
import { DELETED } from '../../core/model.ts';
import { Workspace } from '../../core/workspace.ts';
import type { McpCaller } from '../agent/mcp.ts';
import { readChanges } from '../api/changes.ts';
import { createUser } from '../auth/accounts.ts';
import { sharedHome } from '../shares/grants.ts';
import { createDatabase } from './client.ts';
import { runMigrations } from './migrate.ts';
import { loadWorkspace, syncExchange } from './records.ts';

/** An empty server account, and what makes its devices. */
async function server() {
	const db = createDatabase(':memory:');
	runMigrations(db);
	const { id: userId } = await createUser(db, 'me@example.com', 'correct horse');
	const device = (node: string) => {
		const ws = new Workspace();
		const hlc = new Hlc(node);
		const pending = new Map<string, Rec>();
		let watermark = 0;
		return {
			ws,
			/** Returns what undoes it, in the order to apply. */
			act(changes: Change[]): Change[] {
				return changes
					.map((change) => {
						const { rec, inverse } = ws.stamp(change, hlc.tick());
						pending.set(rec.id, rec);
						return inverse;
					})
					.reverse();
			},
			sync(): void {
				const push = [...pending.values()];
				const answer = syncExchange(db, { user: userId, path: 'device' }, { watermark, push });
				pending.clear();
				for (const rec of answer.records) ws.put(rec);
				watermark = answer.watermark;
			}
		};
	};
	return { db, userId, device };
}

/** A server holding two spaces of one table each, and two devices that have both. */
async function account() {
	const { db, userId, device } = await server();
	const phone = device('phone');
	const laptop = device('laptop');
	const made = ['Home', 'Work'].map((name) => {
		const base = createBase(phone.ws, name);
		phone.act(base.changes);
		const table = createTable(
			phone.ws,
			base.id,
			`${name} list`,
			[{ name: 'Name', type: 'text' }],
			() => defaultViews(names.en)
		);
		phone.act(table.changes);
		phone.act(insertRows(phone.ws, table.id, [{ [table.fieldIds[0]]: name }]).changes);
		return { base: base.id, table: table.id };
	});
	phone.sync();
	laptop.sync();
	const [home, work] = made;
	return { db, userId, device, phone, laptop, home, work };
}

/** What each space shows, by name. */
const shown = (ws: Workspace): Record<string, string[]> =>
	Object.fromEntries(
		ws.bases().map((base) => [base.name, ws.tables(base.id).map((table) => table.name)])
	);

const ORDERS = [
	['the deletion', 'the move'],
	['the move', 'the deletion']
] as const;

describe('spaces changed by two devices apart', () => {
	it.each(ORDERS)('keeps a moved table in view when %s arrives first', async (first) => {
		const { db, userId, device, phone, laptop, home, work } = await account();
		phone.act(deleteRecords(phone.ws, [work.base]));
		laptop.act(moveTable(laptop.ws, home.table, work.base).changes);
		const made = createTable(
			laptop.ws,
			work.base,
			'Fresh',
			[{ name: 'Name', type: 'text' }],
			() => []
		);
		laptop.act(made.changes);

		const [early, late] = first === 'the deletion' ? [phone, laptop] : [laptop, phone];
		const feed = (since?: string) =>
			readChanges(db, { userId, tokenId: 't' } as McpCaller, { base: home.base, since });
		early.sync();
		const read = await feed();
		late.sync();
		early.sync();

		// A mirror that read in between is told the table is there, row included.
		expect((await feed(read.cursor)).changes).toContainEqual(
			expect.objectContaining({ kind: 'row', table: home.table, deleted: false })
		);

		const fresh = device('tablet');
		fresh.sync();
		const server = loadWorkspace(db, userId);
		for (const ws of [server, phone.ws, laptop.ws, fresh.ws]) {
			expect(shown(ws)).toEqual({ Home: ['Home list', 'Fresh'] });
			expect(ws.rows(home.table)).toHaveLength(1);
		}
		expect(sharedHome(db, userId, home.table)).toBe(home.base);
		expect(deletedItems(server)).toEqual([
			expect.objectContaining({ kind: 'base', name: 'Work', holds: 1 })
		]);

		// The space comes back with what it held, and what was moved there goes where it was sent.
		phone.act(restoreDeleted(phone.ws, work.base));
		phone.sync();
		expect(shown(phone.ws)).toEqual({ Home: [], Work: ['Work list', 'Home list', 'Fresh'] });
	});

	it.each(['phone', 'laptop'])(
		'keeps one space when each device deletes one of the two, the %s first',
		async (first) => {
			const { db, userId, phone, laptop, home, work } = await account();
			phone.act(deleteRecords(phone.ws, [home.base]));
			laptop.act(deleteRecords(laptop.ws, [work.base]));

			const [early, late] = first === 'phone' ? [phone, laptop] : [laptop, phone];
			early.sync();
			late.sync();
			early.sync();

			const [kept, gone] = first === 'phone' ? ['Work', 'Home'] : ['Home', 'Work'];
			const server = loadWorkspace(db, userId);
			for (const ws of [server, phone.ws, laptop.ws]) {
				expect(shown(ws)).toEqual({ [kept]: [`${kept} list`] });
				expect(deletedItems(ws)).toEqual([expect.objectContaining({ name: gone, holds: 1 })]);
			}
		}
	);

	it.each(['phone', 'laptop'])(
		'keeps one of two empty spaces when each device deletes one, the %s first',
		async (first) => {
			const { db, userId, device } = await server();
			const phone = device('phone');
			const laptop = device('laptop');
			const [home, work] = ['Home', 'Work'].map((name) => {
				const base = createBase(phone.ws, name);
				phone.act(base.changes);
				return base.id;
			});
			phone.sync();
			laptop.sync();
			phone.act(deleteRecords(phone.ws, [home]));
			laptop.act(deleteRecords(laptop.ws, [work]));

			const [early, late] = first === 'phone' ? [phone, laptop] : [laptop, phone];
			early.sync();
			late.sync();
			early.sync();

			const kept = first === 'phone' ? 'Work' : 'Home';
			for (const ws of [loadWorkspace(db, userId), phone.ws, laptop.ws]) {
				expect(shown(ws)).toEqual({ [kept]: [] });
			}
		}
	);

	it('brings back a deleted space when the only other one is undone apart', async () => {
		const { db, userId, device } = await server();
		const phone = device('phone');
		const laptop = device('laptop');
		const home = createBase(phone.ws, 'Home');
		phone.act(home.changes);
		const undo = phone.act(createBase(phone.ws, 'Side').changes);
		phone.sync();
		laptop.sync();
		laptop.act(deleteRecords(laptop.ws, [home.id]));
		laptop.sync();
		phone.act(undo);
		phone.sync();
		laptop.sync();

		for (const ws of [loadWorkspace(db, userId), phone.ws, laptop.ws]) {
			expect(shown(ws)).toEqual({ Home: [] });
		}
	});

	it('hides the tables a space held when it was deleted, and takes none with an undone creation', async () => {
		const { phone, home, work } = await account();
		phone.act(deleteRecords(phone.ws, [work.base]));
		expect(shown(phone.ws)).toEqual({ Home: ['Home list'] });

		const side = createBase(phone.ws, 'Side');
		const undo = side.changes.map((change) => phone.ws.stamp(change, new Hlc('p').tick()).inverse);
		phone.act(moveTable(phone.ws, home.table, side.id).changes);
		phone.act(undo);
		expect(shown(phone.ws)).toEqual({ Home: ['Home list'] });
	});

	it('lists an undone space and its table together as deleted', async () => {
		const { phone } = await account();
		const side = createBase(phone.ws, 'Side');
		const undoSpace = phone.act(side.changes);
		const scratch = createTable(phone.ws, side.id, 'Scratch', [], () => []);
		const undoTable = phone.act(scratch.changes);
		phone.act(undoTable);
		phone.act(undoSpace);

		expect(deletedItems(phone.ws)).toEqual([
			expect.objectContaining({ kind: 'base', name: 'Side', holds: 1 })
		]);
	});

	it('leaves the first space undone once synced', async () => {
		const { db, userId, device } = await server();
		const phone = device('phone');
		const base = createBase(phone.ws, 'Home');
		const undoSpace = phone.act(base.changes);
		const table = createTable(phone.ws, base.id, 'List', [], () => []);
		const undoTable = phone.act(table.changes);
		phone.sync();
		phone.act(undoTable);
		phone.act(undoSpace);
		phone.sync();

		expect(loadWorkspace(db, userId).bases()).toEqual([]);
		expect(phone.ws.bases()).toEqual([]);
	});

	it('deletes with a space what it shows from a space deleted earlier', async () => {
		const { db, userId, phone, laptop, home, work } = await account();
		phone.act(deleteRecords(phone.ws, [work.base]));
		laptop.act(moveTable(laptop.ws, home.table, work.base).changes);
		laptop.act(createTable(laptop.ws, work.base, 'Fresh', [], () => []).changes);
		phone.sync();
		laptop.sync();
		phone.sync();
		const side = createBase(phone.ws, 'Side');
		phone.act(side.changes);

		phone.act(deleteRecords(phone.ws, [home.base]));
		phone.sync();

		for (const ws of [phone.ws, loadWorkspace(db, userId)]) {
			expect(shown(ws)).toEqual({ Side: [] });
		}
		phone.act(restoreDeleted(phone.ws, home.base));
		expect(shown(phone.ws)).toEqual({ Side: [], Home: ['Home list', 'Fresh'] });
	});

	it('tells both change feeds when a restored space takes its tables back', async () => {
		const { db, userId, phone, laptop, home, work } = await account();
		const feed = (base: string, since?: string) =>
			readChanges(db, { userId, tokenId: 't' } as McpCaller, { base, since });
		phone.act(deleteRecords(phone.ws, [work.base]));
		laptop.act(moveTable(laptop.ws, home.table, work.base).changes);
		const fresh = createTable(laptop.ws, work.base, 'Fresh', [], () => []);
		laptop.act(fresh.changes);
		phone.sync();
		laptop.sync();
		phone.sync();
		const read = await feed(home.base);

		phone.act(restoreDeleted(phone.ws, work.base));
		phone.sync();

		const after = (await feed(home.base, read.cursor)).changes;
		for (const table of [home.table, fresh.id]) {
			expect(after).toContainEqual(
				expect.objectContaining({ kind: 'table', id: table, deleted: true, movedTo: work.base })
			);
		}
		expect((await feed(work.base, undefined)).changes).toContainEqual(
			expect.objectContaining({ kind: 'row', table: home.table, deleted: false })
		);
	});

	it('tells the showing space when a table left out of a deleted one moves on', async () => {
		const { db, userId, phone, laptop, home, work } = await account();
		const feed = (since?: string) =>
			readChanges(db, { userId, tokenId: 't' } as McpCaller, { base: home.base, since });
		const side = createBase(phone.ws, 'Side');
		phone.act(side.changes);
		phone.act(deleteRecords(phone.ws, [work.base]));
		const fresh = createTable(laptop.ws, work.base, 'Fresh', [], () => []);
		laptop.act(fresh.changes);
		phone.sync();
		laptop.sync();
		phone.sync();
		const read = await feed();

		phone.act(moveTable(phone.ws, fresh.id, side.id).changes);
		phone.sync();

		expect((await feed(read.cursor)).changes).toContainEqual(
			expect.objectContaining({ kind: 'table', id: fresh.id, deleted: true, movedTo: side.id })
		);
	});

	it('names no destination once the space a table moved to is deleted', async () => {
		const { db, userId, phone, home, work } = await account();
		phone.act(moveTable(phone.ws, home.table, work.base).changes);
		phone.act(deleteRecords(phone.ws, [work.base]));
		phone.sync();

		const { changes } = await readChanges(db, { userId, tokenId: 't' } as McpCaller, {
			base: home.base
		});
		const table = changes.find((change) => change.id === home.table);
		expect(table).toMatchObject({ deleted: true });
		expect(table).not.toHaveProperty('movedTo');
	});

	it('keeps a table made since a restore when an app older than `held` deletes again', async () => {
		const { phone, work } = await account();
		phone.act(deleteRecords(phone.ws, [work.base]));
		phone.act(restoreDeleted(phone.ws, work.base));
		phone.act(createTable(phone.ws, work.base, 'Since', [], () => []).changes);
		phone.act(updateRecord(phone.ws, work.base, { [DELETED]: true }));

		expect(shown(phone.ws)).toEqual({ Home: ['Home list'] });
	});
});
