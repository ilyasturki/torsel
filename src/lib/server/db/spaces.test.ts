import names from '#lib/i18n/names.ts';
import { describe, expect, it } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows,
	moveTable
} from '../../core/actions.ts';
import { Hlc } from '../../core/clock.ts';
import { deletedItems, restoreDeleted } from '../../core/deleted.ts';
import type { Change, Rec } from '../../core/model.ts';
import { Workspace } from '../../core/workspace.ts';
import type { McpCaller } from '../agent/mcp.ts';
import { readChanges } from '../api/changes.ts';
import { createUser } from '../auth/accounts.ts';
import { sharedHome } from '../shares/grants.ts';
import { createDatabase } from './client.ts';
import { runMigrations } from './migrate.ts';
import { loadWorkspace, syncExchange } from './records.ts';

/** A server holding two spaces of one table each, and two devices that have both. */
async function account() {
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
			act(changes: Change[]): void {
				for (const change of changes) {
					const { rec } = ws.stamp(change, hlc.tick());
					pending.set(rec.id, rec);
				}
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
});
