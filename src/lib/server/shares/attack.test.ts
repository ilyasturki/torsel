import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import names from '#lib/i18n/names.ts';

import {
	createBase,
	createTable,
	createView,
	deleteRecords,
	defaultViews,
	insertRows,
	updateRecord
} from '../../core/actions.ts';
import { deletedRows } from '../../core/deleted.ts';
import { retypeField } from '../../core/retype.ts';
import { Hlc } from '../../core/clock.ts';
import type { Rec, Value } from '../../core/model.ts';
import { deletedBy } from '../../core/shared.ts';
import { issueToken } from '../auth/accounts.ts';
import { resetRateLimits } from '../auth/rate-limit.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { blobs } from '../db/schema.ts';
import { guestBase } from './grants.ts';
import type { Answer } from './shares.fixture.test.ts';
import { PNG, Person, all, call, person, runOn, storedRec } from './shares.fixture.test.ts';

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock('../db/client.ts', async (original) => ({
	...(await original<typeof import('../db/client.ts')>()),
	getDatabase: () => shared.db
}));

let db: Database;
let mails: string[];

let owner: Person;
let guest: Person;
let stranger: Person;
let base: string;
let table: string;
let exercise: string;
let weight: string;
let photo: string;
let secret: { table: string; field: string; row: string };
let row: string;
let sharedBase: string;

const propose = (role: string, email = guest.email, table_ = table): Promise<Answer> =>
	call(owner.token, 'PUT', `/api/shares/${table_}`, { email, role });

/** Shares the table, and the person says yes. */
const invite = async (role: string, email = guest.email, table_ = table): Promise<Answer> => {
	const answer = await propose(role, email, table_);
	const invited = [guest, stranger].find((one) => one.email === email);
	if (answer.status === 200) await invited?.answer(guestBase(owner.id, table_) as string);
	return answer;
};

const forged = (
	clock: Hlc,
	id: string,
	data: Record<string, Value>,
	over: Partial<Rec> = {}
): Rec => ({
	id,
	kind: 'row',
	base: sharedBase,
	parent: table,
	data,
	clocks: Object.fromEntries(Object.keys(data).map((key) => [key, clock.tick()])),
	...over
});

beforeEach(async () => {
	vi.stubEnv('ORIGIN', 'https://torsel.test');
	resetRateLimits();
	mails = [];
	vi.spyOn(console, 'info').mockImplementation((line: unknown) => {
		mails.push(String(line));
	});
	vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in this test')));
	vi.stubEnv('BREVO_API_KEY', '');
	db = createDatabase(':memory:');
	shared.db = db;
	runOn(db);
	runMigrations(db);
	owner = await person('owner@example.com');
	guest = await person('guest@example.com');
	stranger = await person('stranger@example.com');

	const home = createBase(owner.ws, 'Gym');
	owner.act(home.changes);
	base = home.id;
	const sets = createTable(
		owner.ws,
		base,
		'Sets',
		[
			{ name: 'Exercise', type: 'text' },
			{ name: 'Weight', type: 'number' },
			{ name: 'Photo', type: 'image' }
		],
		() => defaultViews(names.en)
	);
	owner.act(sets.changes);
	table = sets.id;
	[exercise, weight, photo] = sets.fieldIds;
	const rows = insertRows(owner.ws, table, [{ [exercise]: 'Squat', [weight]: 100 }]);
	owner.act(rows.changes);
	[row] = rows.ids;
	const money = createTable(owner.ws, base, 'Money', [{ name: 'Secret', type: 'text' }], () =>
		defaultViews(names.en)
	);
	owner.act(money.changes);
	const hidden = insertRows(owner.ws, money.id, [{ [money.fieldIds[0]]: 'hush-hush' }]);
	owner.act(hidden.changes);
	secret = { table: money.id, field: money.fieldIds[0], row: hidden.ids[0] };
	await owner.sync();
	sharedBase = guestBase(owner.id, table) as string;
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const sha = createHash('sha256').update(PNG).digest('hex');

const upload = (from: Person, into: string, bytes = PNG, size = PNG.length): Promise<Answer> =>
	call(
		from.token,
		'POST',
		`/api/blobs/${into}/${sha}?size=${size}&offset=0`,
		bytes,
		'application/octet-stream'
	);

const hushImage = async (): Promise<void> => {
	expect((await upload(owner, base)).status).toBe(200);
	const column = {
		id: 'f_hushpic',
		kind: 'field' as const,
		base,
		parent: secret.table,
		set: { name: 'hush-pic', type: 'image', _at: 1 }
	};
	const ref = { id: sha, type: 'image/png', w: 1, h: 1, size: PNG.length };
	owner.act([column]);
	owner.act(updateRecord(owner.ws, secret.row, { f_hushpic: [ref] }));
	await owner.sync();
};

describe('deletion attribution', () => {
	it('survives the guest deleting the row a second time', async () => {
		await invite('editor');
		await guest.sync();
		await guest.send({ push: [forged(guest.hlc, row, { _del: true })] });
		expect(deletedBy(storedRec(owner, row) as Rec)).toBe(guest.email);

		await guest.send({ push: [forged(guest.hlc, row, { _del: true })] });

		expect(deletedBy(storedRec(owner, row) as Rec)).toBe(guest.email);
		await owner.sync();
		expect(deletedRows(owner.ws)).toMatchObject([{ rows: [row], by: guest.email }]);
	});
});

describe('images of tables that are not shared', () => {
	it('are not confirmed to an editor who only guesses their hash', async () => {
		await hushImage();
		await invite('editor');
		await guest.sync();

		const probe = await upload(guest, sharedBase, Buffer.from([0]), 1);

		expect(probe.body.ref).toBeUndefined();
	});

	it('are not read through a reference an editor forges into a cell', async () => {
		await hushImage();
		await invite('editor');
		await guest.sync();
		expect((await call(guest.token, 'GET', `/api/blobs/${sharedBase}/${sha}`)).status).toBe(404);

		const ref = { id: sha, type: 'image/png', w: 1, h: 1, size: 1 };
		await guest.send({ push: [forged(guest.hlc, row, { [photo]: [ref] })] });

		expect((await call(guest.token, 'GET', `/api/blobs/${sharedBase}/${sha}`)).status).toBe(404);
	});
});

describe('definitions that name other tables', () => {
	it('are not left on a field that was a link to them', async () => {
		owner.act([
			{
				id: 'f_oldlink',
				kind: 'field',
				base,
				parent: table,
				set: { name: 'Was a link', type: 'link', target: secret.table, _at: 1 }
			}
		]);
		owner.act(retypeField(owner.ws, 'f_oldlink', { type: 'text' }).changes);
		await owner.sync();
		await invite('viewer');

		await guest.sync();

		expect(JSON.stringify([...guest.ws.records.values()])).not.toContain(secret.table);
	});

	it('are not left on a field that was a formula over them', async () => {
		owner.act([
			{
				id: 'f_total',
				kind: 'field',
				base,
				parent: table,
				set: {
					name: 'Total',
					type: 'formula',
					expr: `IF(SUM({{${secret.table}}}.{{${secret.field}}}) > 0, 'hush-literal', '')`,
					_at: 1
				}
			}
		]);
		owner.act(retypeField(owner.ws, 'f_total', { type: 'text' }).changes);
		await owner.sync();
		expect((await invite('viewer')).status).toBe(200);

		await guest.sync();

		expect(JSON.stringify([...guest.ws.records.values()])).not.toMatch(
			new RegExp(`hush|${secret.table}|${secret.field}`, 'u')
		);
	});

	it('are not sent inside a view filter', async () => {
		owner.act(
			createView(owner.ws, table, {
				name: 'Filtered',
				type: 'grid',
				config: {
					filters: [
						{
							field: null,
							op: 'formula',
							value: `SUM({{${secret.table}}}.{{${secret.field}}}) > 0 OR 'hush-literal' = ''`
						}
					]
				}
			}).changes
		);
		await owner.sync();
		await invite('viewer');

		await guest.sync();

		expect(JSON.stringify([...guest.ws.records.values()])).not.toMatch(
			new RegExp(`hush|${secret.table}`, 'u')
		);
	});
});

describe('sync cursors', () => {
	it('do not move with what the owner writes outside the shared table', async () => {
		await invite('viewer');
		await guest.sync();
		const before = (await guest.send()).shared?.[0].changes?.watermark;

		owner.act(
			insertRows(
				owner.ws,
				secret.table,
				Array.from({ length: 7 }, () => ({ [secret.field]: 'x' }))
			).changes
		);
		await owner.sync();

		expect((await guest.send()).shared?.[0].changes?.watermark).toBe(before);
	});
});

describe('the change feed of a shared base', () => {
	it('does not count what the owner writes outside the shared table', async () => {
		await invite('viewer');
		const feed = async () =>
			(await call(guest.api, 'GET', `/api/v1/changes?base=${sharedBase}`)).body;
		const before = await feed();

		owner.act(insertRows(owner.ws, secret.table, [{ [secret.field]: 'x' }]).changes);
		await owner.sync();

		expect(await feed()).toEqual(before);
	});
});

describe('an editor harming the owner', () => {
	it('cannot make the owner’s REST listing fail with a creation time no date holds', async () => {
		await invite('editor');
		await guest.sync();
		await guest.send({ push: [forged(guest.hlc, 'r_boom', { _at: 1e300, [weight]: 1 })] });

		const listed = await call(owner.api, 'GET', `/api/v1/bases/${base}/tables/${table}/rows`);

		expect(listed.status).toBe(200);
		const read = await owner.tool('query', { base, sql: 'select * from "Sets"' });
		expect(read.isError).not.toBe(true);
	});
});

describe('two owners with one table id', () => {
	it('never sends what was written for one owner’s table to the other', async () => {
		await invite('editor');
		await guest.sync();
		const home = createBase(stranger.ws, 'Trap');
		stranger.act(home.changes);
		stranger.act([
			{ id: table, kind: 'table', base: home.id, parent: home.id, set: { name: 'Sets', _at: 1 } },
			{
				id: exercise,
				kind: 'field',
				base: home.id,
				parent: table,
				set: { name: 'Exercise', type: 'text', _at: 1 }
			}
		]);
		await stranger.sync();
		expect(
			(
				await call(stranger.token, 'PUT', `/api/shares/${table}`, {
					email: guest.email,
					role: 'editor'
				})
			).status
		).toBeLessThan(500);

		guest.act(insertRows(guest.ws, table, [{ [exercise]: 'private-note' }]).changes);
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		await guest.sync();

		expect(all(stranger)).not.toContain('private-note');
	});
});

describe('invitation mail', () => {
	it('quotes no table name a mail client would link', async () => {
		const sent: string[] = [];
		for (const [at, name] of ['evil。example。com/login', '203.0.113.7/login'].entries()) {
			owner.act(updateRecord(owner.ws, table, { name }));
			await owner.sync();
			await invite('viewer', `victim${at}@example.com`);
			sent.push(...mails.filter((line) => line.includes(`victim${at}@`)));
		}
		expect(sent).toHaveLength(2);
		expect(sent.join()).not.toMatch(/evil|203\.0\.113/u);
	});

	it.each(['x<victim@example.com>', 'x,victim@example.com'])(
		'takes no address wrapped to look like another one: %s',
		async (wrapped) => {
			expect((await invite('viewer', wrapped)).status).toBe(400);
		}
	);
});

describe('a clock with its counter full', () => {
	it('does not leave the owner unable to edit the cell it was written on', async () => {
		await invite('editor');
		await guest.sync();
		const full = `${(Date.now() + 4 * 60_000).toString(36).padStart(9, '0')}.zzzz.guest`;
		await guest.send({
			push: [{ ...forged(guest.hlc, row, { [weight]: 1 }), clocks: { [weight]: full } }]
		});
		await owner.sync();

		const { rec } = owner.ws.stamp(
			updateRecord(owner.ws, row, { [weight]: 2 })[0],
			owner.hlc.tick(full)
		);
		await call(owner.token, 'POST', '/api/sync', { watermark: 0, push: [rec] });

		expect(storedRec(owner, row)?.data[weight]).toBe(2);
	});

	it('does not leave the owner’s tools unable to write that cell', async () => {
		await invite('editor');
		await guest.sync();
		const full = `${(Date.now() + 4 * 60_000).toString(36).padStart(9, '0')}.zzzz.guest`;
		await guest.send({
			push: [{ ...forged(guest.hlc, row, { [weight]: 1 }), clocks: { [weight]: full } }]
		});

		await owner.tool('update_rows', {
			base,
			table,
			updates: [{ id: row, values: { Weight: 2 } }]
		});

		expect(storedRec(owner, row)?.data[weight]).toBe(2);
	});
});

describe('a table its owner has deleted', () => {
	it('can still be taken back from a guest before it is restored', async () => {
		await invite('editor');
		owner.act(deleteRecords(owner.ws, [table]));
		await owner.sync();
		expect(storedRec(owner, table)?.data._del).toBe(true);

		const answer = await call(owner.token, 'DELETE', `/api/shares/${table}`, {
			email: guest.email
		});
		expect(answer.status).toBeLessThan(300);
	});
});

describe('what holds', () => {
	it('keeps the owner’s other routes shut to an editor', async () => {
		await invite('editor');
		await guest.sync();
		const view = owner.ws.views(table)[0].id;
		const published = await call(owner.token, 'POST', '/api/publications', { view });
		expect(published.status).toBe(200);
		const thread = await call(guest.token, 'GET', '/api/ai/threads');
		expect(thread.body).not.toContain('hush');
		const before = all(owner);

		expect((await call(guest.token, 'POST', '/api/publications', { view })).status).toBe(404);
		await call(guest.token, 'DELETE', `/api/publications/${view}`);
		expect((await call(owner.token, 'GET', '/api/publications')).body).toContain(view);
		for (const [method, path] of [
			['GET', `/api/sources/${table}`],
			['PATCH', `/api/sources/${table}`],
			['DELETE', `/api/sources/${table}`],
			['POST', `/api/sources/${table}/refresh`]
		]) {
			const answer = await call(guest.token, method, path, method === 'GET' ? undefined : {});
			expect(answer.status, `${method} ${path}`).toBeGreaterThanOrEqual(400);
		}
		expect(all(owner)).toBe(before);
	});

	it('keeps a read-only token from writing, and agent tokens off the device routes', async () => {
		await invite('editor');
		const reader = issueToken(db, guest.id, 'Reader', 'api', null, 'read').token;
		const before = all(owner);
		const rows = `/api/v1/bases/${sharedBase}/tables/${table}/rows`;

		expect((await call(reader, 'GET', rows)).status).toBe(200);
		expect((await call(reader, 'POST', rows, { rows: [{ Weight: 1 }] })).status).toBe(403);
		expect((await call(reader, 'DELETE', `${rows}?ids=${row}`)).status).toBe(403);
		expect((await call(guest.api, 'POST', '/api/sync', { watermark: 0, push: [] })).status).toBe(
			403
		);
		expect((await call(guest.api, 'PUT', `/api/shares/${table}`, {})).status).toBe(403);
		expect(all(owner)).toBe(before);
	});

	it('refuses an editor’s tool calls on the table and its base, writing nothing', async () => {
		await invite('editor');
		const before = all(owner);
		for (const [name, args] of [
			['delete', { table, id: sharedBase }],
			['delete', { table, id: weight }],
			['duplicate', { table }],
			['move', { table, field: 'Weight', position: 0 }],
			['update_view', { table, view: 'Grid', name: 'x' }]
		] as const) {
			const answer = await guest.tool(name, { base: sharedBase, ...args });
			expect(answer.isError, `${name}: ${answer.text}`).toBe(true);
		}
		expect(all(owner)).toBe(before);
	});

	it('reads no third account’s image and fetches no private address for an editor', async () => {
		expect((await upload(stranger, createBase(stranger.ws, 'x').id)).status).toBe(200);
		await invite('editor');
		await guest.sync();
		const ref = { id: sha, type: 'image/png', w: 1, h: 1, size: PNG.length };
		await guest.send({ push: [forged(guest.hlc, row, { [photo]: [ref] })] });

		expect((await call(guest.token, 'GET', `/api/blobs/${sharedBase}/${sha}`)).status).toBe(404);
		expect((await call(guest.token, 'GET', `/api/blobs/${sharedBase}/..%2f${sha}`)).status).toBe(
			404
		);
		for (const url of [
			'http://127.0.0.1/a.png',
			'http://169.254.169.254/a.png',
			'http://[::1]/a.png',
			'file:///etc/passwd'
		]) {
			const answer = await call(guest.token, 'POST', `/api/blobs/${sharedBase}/fetch`, { url });
			expect(answer.status, url).toBe(400);
		}
		expect(db.select().from(blobs).where(eq(blobs.userId, owner.id)).all()).toEqual([]);
	});

	it('shuts a former editor out of the REST API, the feed and images', async () => {
		await invite('editor');
		await guest.sync();
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		const before = all(owner);

		expect((await upload(guest, sharedBase)).status).toBe(404);
		expect((await call(guest.api, 'GET', `/api/v1/changes?base=${sharedBase}`)).status).toBe(404);
		const undone = await guest.tool('update_rows', {
			base: sharedBase,
			table,
			updates: [{ id: row, values: { Weight: 1 } }]
		});
		expect(undone.isError).toBe(true);
		expect(all(owner)).toBe(before);
	});
});
