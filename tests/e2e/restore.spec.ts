import { DatabaseSync } from 'node:sqlite';

import type { Account } from './harness.ts';
import {
	cell,
	editCell,
	expect,
	mint,
	rpc,
	seedLifts,
	signIn,
	test,
	watchErrors
} from './harness.ts';

type Snapshot = { account: string; tables: Record<string, Record<string, unknown>[]> };

const TABLES = ['records', 'sync_counters', 'sync_marks'];

function withDatabase<T>(run: (db: DatabaseSync) => T): T {
	const db = new DatabaseSync(test.info().project.metadata.database, { timeout: 30_000 });
	try {
		return run(db);
	} finally {
		db.close();
	}
}

function backup(account: Account): Snapshot {
	return withDatabase((db) => {
		const { id } = db.prepare('select id from users where email = ?').get(account.email) as {
			id: string;
		};
		return {
			account: id,
			tables: Object.fromEntries(
				TABLES.map((table) => [
					table,
					db.prepare(`select * from ${table} where user_id = ?`).all(id)
				])
			)
		};
	});
}

/** Only this account's part of the file, since the other specs share it. */
function restore({ account, tables }: Snapshot): void {
	withDatabase((db) => {
		db.exec('begin immediate');
		for (const [table, rows] of Object.entries(tables)) {
			db.prepare(`delete from ${table} where user_id = ?`).run(account);
			for (const row of rows) {
				const columns = Object.keys(row);
				db.prepare(
					`insert into ${table} (${columns.join(', ')}) values (${columns.map(() => '?').join(', ')})`
				).run(...(Object.values(row) as (string | number)[]));
			}
		}
		db.exec('commit');
	});
}

test('every device refills a server put back to an earlier state, and gets what it holds', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedLifts(context.request);
	const token = await mint(context.request);
	const held = async (): Promise<string> =>
		(
			await rpc(context.request, token, 'query', {
				base: 'Gym',
				sql: 'select * from "Lifts"'
			})
		).content
			.map(({ text }) => text)
			.join('');
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();

	const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(other, account);
	const second = await other.newPage();
	watchErrors(second, pageErrors);
	await second.goto(path);
	await expect(cell(second, 'Squat')).toBeVisible();

	const earlier = backup(account);
	await editCell(page, 'Squat', 'Front squat');
	await expect.poll(held).toContain('Front squat');

	restore(earlier);
	expect(await held()).not.toContain('Front squat');
	await rpc(context.request, token, 'add_rows', {
		base: 'Gym',
		table: 'Lifts',
		rows: [{ Exercise: 'Deadlift', Kg: 140 }]
	});

	await page.reload();
	await expect(cell(page, 'Deadlift')).toBeVisible();
	await expect(cell(page, 'Front squat')).toBeVisible();
	await expect.poll(held).toContain('Front squat');

	await second.reload();
	await expect(cell(second, 'Front squat')).toBeVisible();
	await expect(cell(second, 'Deadlift')).toBeVisible();
	await other.close();
});
