import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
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
import { MAX_IMAGE_BYTES } from '../../core/images.ts';
import { deletedRows, restoreRows } from '../../core/deleted.ts';
import { retypeField } from '../../core/retype.ts';
import { Hlc } from '../../core/clock.ts';
import { newRows } from '../../core/autofill.ts';
import type { FieldDef, FillSpec, Rec, Value } from '../../core/model.ts';
import { CREATED } from '../../core/model.ts';
import { duplicateTable } from '../../core/duplicate.ts';
import { BY_GUEST, deletedBy, openedToGuests } from '../../core/shared.ts';
import { issueToken } from '../auth/accounts.ts';
import { resetRateLimits } from '../auth/rate-limit.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { blobUploads, blobs, records, shares } from '../db/schema.ts';
import { MAX_GUEST_UNFINISHED } from '../images/store.ts';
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

describe('a push naming the owner’s images', () => {
	const refs = Array.from({ length: 20 }, (_, at) => ({
		id: createHash('sha256').update(String(at)).digest('hex'),
		type: 'image/png',
		w: 1,
		h: 1,
		size: 1
	}));

	it('costs the same few reads for a thousand rows as for one', async () => {
		for (const { id } of refs) {
			db.insert(blobs)
				.values({
					userId: owner.id,
					baseId: base,
					id,
					type: 'image/png',
					size: 1,
					w: 1,
					h: 1,
					data: PNG,
					createdAt: new Date()
				})
				.run();
		}
		const rows = insertRows(
			owner.ws,
			table,
			Array.from({ length: 1600 }, (_, at) => ({ [exercise]: `Set ${at}` }))
		);
		owner.act(rows.changes);
		owner.act(updateRecord(owner.ws, rows.ids[0], { [photo]: refs }));
		const pending = [...owner.pending.values()];
		owner.pending.clear();
		for (let from = 0; from < pending.length; from += 1000) {
			await owner.send({ push: pending.slice(from, from + 1000) });
		}
		await invite('editor');
		await guest.sync();

		const push = rows.ids
			.slice(1, 1001)
			.map((id) => forged(guest.hlc, id, { [photo]: refs as unknown as Value }));
		const started = performance.now();
		const answer = await guest.send({ push });
		const took = performance.now() - started;

		expect(answer.refused).toEqual([]);
		expect(took).toBeLessThan(5_000);
		console.warn(`1,000 rows of 20 images: ${Math.round(took)} ms`);
		expect(storedRec(owner, rows.ids[1000])?.data[photo]).toHaveLength(20);
	});
});

describe('the owner’s allowance', () => {
	it('fills none of the rows an editor adds, by hand or by key, however they are written', async () => {
		const fill = { prompt: `Weight of {{${exercise}}}`, web: false, auto: true, since: 0 };
		owner.act(updateRecord(owner.ws, weight, { fill }));
		await owner.sync();
		await invite('editor');
		await guest.sync();
		const row = (id: string, data: Record<string, Value>): Rec =>
			forged(guest.hlc, id, { [exercise]: 'Row', [CREATED]: Date.now(), ...data });
		await guest.send({ push: [row('r_a', {}), row('r_b', { [BY_GUEST]: null })] });
		await guest.send({ push: [row('r_a', { [BY_GUEST]: null })] });
		const body = { rows: [{ Exercise: 'By key' }] };
		expect(
			(await call(guest.api, 'POST', `/api/v1/bases/${sharedBase}/tables/${table}/rows`, body))
				.status
		).toBeLessThan(300);

		await owner.sync();
		owner.act(insertRows(owner.ws, table, [{ [exercise]: 'Mine' }]).changes);

		const field = owner.ws.field(weight) as FieldDef;
		const all = owner.ws.rows(table);
		expect(all.map((rec) => rec.data[exercise])).toEqual(
			expect.arrayContaining(['Row', 'By key', 'Mine'])
		);
		const fresh = newRows(field, field.fill as FillSpec, all).map((rec) => rec.data[exercise]);
		expect(fresh).toContain('Mine');
		expect(fresh).not.toContain('Row');
		expect(fresh).not.toContain('By key');
		await guest.sync();
		expect(JSON.stringify([...guest.ws.records.values()])).not.toContain(BY_GUEST);
	});
});

describe('the mark of a table a guest could write in', () => {
	const marked = async (): Promise<boolean> => {
		await owner.sync();
		return openedToGuests(owner.ws.get(table));
	};
	const give = (role: string): Promise<Answer> =>
		call(owner.token, 'PATCH', `/api/shares/${table}`, { email: guest.email, role });

	it('reaches the owner once an editor says yes, and outlives them', async () => {
		await propose('editor');
		expect(await marked()).toBe(false);
		await guest.answer(sharedBase);
		expect(await marked()).toBe(true);

		await give('viewer');
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		expect(await marked()).toBe(true);
		const copy = duplicateTable(owner.ws, table, 'Copy');
		owner.act(copy.changes);
		await owner.sync();
		expect(openedToGuests(storedRec(owner, copy.id))).toBe(true);
	});

	it('is not put for a viewer until they may edit', async () => {
		await invite('viewer');
		expect(await marked()).toBe(false);
		await give('editor');
		expect(await marked()).toBe(true);
		await guest.sync();
		expect(JSON.stringify([...guest.ws.records.values()])).not.toContain(BY_GUEST);
	});

	it('comes with a removal undone as an editor', async () => {
		await invite('viewer');
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		const undo = { email: guest.email, role: 'editor', notify: false };
		await call(owner.token, 'PUT', `/api/shares/${table}`, undo);
		expect(await marked()).toBe(true);
	});
});

describe('a row the owner left empty', () => {
	it('is not filled on the owner’s allowance from what an editor writes in it', async () => {
		const fill = { prompt: `Weight of {{${exercise}}}`, web: false, auto: true, since: 0 };
		owner.act(updateRecord(owner.ws, weight, { fill }));
		const blank = insertRows(owner.ws, table, [{}]);
		owner.act(blank.changes);
		await owner.sync();
		await invite('editor');
		await guest.sync();
		const field = owner.ws.field(weight) as FieldDef;
		const fresh = () =>
			newRows(field, field.fill as FillSpec, owner.ws.rows(table)).map((rec) => rec.id);
		expect(fresh()).toContain(blank.ids[0]);

		guest.act(updateRecord(guest.ws, blank.ids[0], { [exercise]: 'Theirs' }));
		await guest.sync();
		await owner.sync();
		expect(owner.ws.get(blank.ids[0])?.data[exercise]).toBe('Theirs');
		expect(fresh()).not.toContain(blank.ids[0]);
	});
});

describe('a row an editor fills', () => {
	const push = (data: Record<string, Value>, id = row) =>
		guest.send({ push: [forged(guest.hlc, id, data)] });

	it('holds no cell past what a cell takes', async () => {
		await invite('editor');
		await guest.sync();

		const answer = await push({ [exercise]: 'x'.repeat(50_001) });

		expect(answer.refused).toEqual([{ id: row, keys: [exercise] }]);
		expect(storedRec(owner, row)?.data[exercise]).toBe('Squat');
		expect((await push({ [exercise]: 'x'.repeat(50_000) })).refused).toEqual([]);
	});

	it('never grows past what the owner’s next edit or deletion can send', async () => {
		const columns = Array.from({ length: 12 }, (_, at) => `f_note${at}`);
		owner.act(
			columns.map((id) => ({
				id,
				kind: 'field' as const,
				base,
				parent: table,
				set: { name: id, type: 'longtext', _at: 1 }
			}))
		);
		await owner.sync();
		await invite('editor');
		await guest.sync();

		const refused: string[] = [];
		for (const id of columns) {
			const answer = await push({ [id]: 'é'.repeat(50_000) });
			refused.push(...answer.refused.flatMap(({ keys }) => keys));
		}
		expect(refused).toEqual(columns.slice(2));
		expect(
			(await push(Object.fromEntries(columns.map((id) => [id, 'é'.repeat(9_000)])))).refused
		).toEqual([]);

		await owner.sync();
		owner.act(updateRecord(owner.ws, row, { [exercise]: 'y'.repeat(50_000) }));
		const [mine] = owner.pending.values();
		expect(Buffer.byteLength(JSON.stringify(mine))).toBeLessThan(400_000);
		await owner.sync();
		expect(storedRec(owner, row)?.data[exercise]).toHaveLength(50_000);

		expect((await push({ [weight]: 1 })).refused).toEqual([]);
		expect((await push({ _del: true })).refused).toEqual([]);
		expect(deletedBy(storedRec(owner, row) as Rec)).toBe(guest.email);
	});

	it('is still edited down and deleted by its owner once past every limit', async () => {
		const long = 'x'.repeat(2_100_000);
		const rec = storedRec(owner, row) as Rec;
		const huge = { ...rec, data: { ...rec.data, [exercise]: long } };
		db.update(records)
			.set({ record: huge })
			.where(and(eq(records.userId, owner.id), eq(records.id, row)))
			.run();
		owner.ws.replace(huge);
		const send = async (data: Record<string, Value>) => {
			owner.act(updateRecord(owner.ws, row, data));
			return owner.sync();
		};

		expect((await send({ [exercise]: `${long}x` })).refused).toEqual([
			{ id: row, keys: [exercise] }
		]);
		expect((await send({ [weight]: 200 })).refused).toEqual([]);
		expect((await send({ [exercise]: long.slice(1) })).refused).toEqual([]);
		owner.act(deleteRecords(owner.ws, [row]));
		expect((await owner.sync()).refused).toEqual([]);
		expect(storedRec(owner, row)?.data._del).toBe(true);
	});

	it.each<[string, () => string, Value]>([
		['a day no calendar has', () => 'f_day', '9999-99-99'],
		['an hour no clock has', () => 'f_day', '2026-12-01T99:99'],
		['a number for a date', () => 'f_day', 5e15],
		['a list for a number', () => weight, ['1', '2']],
		['a text for a number', () => weight, '12'],
		['a list for a text', () => exercise, ['a']],
		['a number for a text', () => exercise, 1],
		['an object', () => exercise, { a: 1 }],
		['a list of anything for images', () => photo, ['a']]
	])('takes no %s', async (_, field, value) => {
		owner.act([
			{
				id: 'f_day',
				kind: 'field',
				base,
				parent: table,
				set: { name: 'Day', type: 'date', _at: 1 }
			}
		]);
		await owner.sync();
		await invite('editor');
		await guest.sync();
		const before = storedRec(owner, row);

		expect((await push({ [field()]: value })).refused).toEqual([{ id: row, keys: [field()] }]);

		expect(storedRec(owner, row)).toEqual(before);
	});

	it('takes nothing once its owner deleted it, so nothing comes back with it', async () => {
		await invite('editor');
		await guest.sync();
		owner.act(deleteRecords(owner.ws, [row]));
		await owner.sync();
		const before = storedRec(owner, row);

		const answer = await push({ [exercise]: 'planted', [weight]: 1 });

		expect(answer.refused).toEqual([{ id: row, keys: [exercise, weight] }]);
		expect(storedRec(owner, row)).toEqual(before);
	});
});

describe('a row both deleted', () => {
	it('stays deleted by its owner, though the guest deleted it last', async () => {
		await invite('editor');
		await guest.sync();
		owner.act(deleteRecords(owner.ws, [row]));
		await new Promise((resolve) => setTimeout(resolve, 5));
		guest.act(deleteRecords(guest.ws, [row]));
		await guest.sync();
		expect(deletedBy(storedRec(owner, row) as Rec)).toBe(guest.email);
		await owner.sync();
		expect(deletedBy(storedRec(owner, row) as Rec)).toBeNull();

		await guest.send({ push: [forged(guest.hlc, row, { _del: null })] });
		expect(storedRec(owner, row)?.data._del).toBe(true);
		await owner.sync();
		expect(owner.ws.live(row)).toBeUndefined();
	});
});

describe('a row an editor deletes', () => {
	const stand = async (): Promise<Hlc> => {
		await invite('editor');
		await guest.sync();
		return new Hlc('guest');
	};
	const restored = async (): Promise<Rec | undefined> => {
		await owner.sync();
		owner.act(restoreRows(owner.ws, [row]));
		await owner.sync();
		return storedRec(owner, row);
	};

	it('keeps its cells when the same push empties it', async () => {
		const clock = await stand();
		const answer = await guest.send({
			push: [forged(clock, row, { [exercise]: null, [weight]: 0, _del: true })]
		});
		expect(answer.refused).toEqual([]);
		expect(storedRec(owner, row)?.data).toMatchObject({ [exercise]: 'Squat', _del: true });
		expect((await restored())?.data).toMatchObject({ [exercise]: 'Squat', [weight]: 100 });
	});

	it('takes no cell after that, and still comes back by the guest’s undo with what they typed', async () => {
		const clock = await stand();
		await guest.send({ push: [forged(clock, row, { _del: true })] });
		const answer = await guest.send({ push: [forged(clock, row, { [exercise]: 'defaced' })] });
		expect(answer.refused).toEqual([{ id: row, keys: [exercise] }]);
		expect(storedRec(owner, row)?.data[exercise]).toBe('Squat');
		await guest.send({ push: [forged(clock, row, { _del: null, [exercise]: 'Bench' })] });
		expect(storedRec(owner, row)?.data).toMatchObject({ [exercise]: 'Bench', _del: null });
	});
});

describe('the owner’s room for images', () => {
	const part = (from: Person, into: string, at: number, size: number) =>
		call(
			from.token,
			'POST',
			`/api/blobs/${into}/${at.toString(16).padStart(64, '0')}?size=${size}&offset=0`,
			Buffer.from('x'),
			'application/octet-stream'
		);
	const reserved = (): number =>
		db
			.select({ size: blobUploads.size })
			.from(blobUploads)
			.where(eq(blobUploads.userId, owner.id))
			.all()
			.reduce((sum, { size }) => sum + size, 0);

	it('is not taken by images an editor only announces, and is whole again once they are out', async () => {
		await invite('editor');
		for (let at = 0; at < 120; at += 1) {
			expect((await part(guest, sharedBase, at, MAX_IMAGE_BYTES)).status).toBe(200);
		}
		expect(reserved()).toBeLessThanOrEqual(MAX_GUEST_UNFINISHED);
		expect((await upload(owner, base)).status).toBe(200);
		expect((await part(owner, base, 999, 1000)).status).toBe(200);
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		expect(reserved()).toBe(1000);
	});
});

describe('the settings of a field', () => {
	it.each(['viewer', 'editor'])('tell a %s neither the place nor the prompt', async (role) => {
		owner.act([
			{
				id: exercise,
				kind: 'field',
				base,
				parent: table,
				set: {
					lookup: {
						provider: 'places',
						near: '48.8771,2.3412',
						nearName: 'hush street',
						map: { city: 'f_city' }
					},
					fill: { prompt: 'hush prompt', web: true, auto: true, since: 1 },
					auto: true,
					someday: 'hush setting'
				}
			}
		]);
		await owner.sync();
		await invite(role);
		await guest.sync();

		const read = [
			JSON.stringify([...guest.ws.records.values()]),
			JSON.stringify((await call(guest.api, 'GET', `/api/v1/bases/${sharedBase}`)).body),
			(await guest.tool('describe_base', { base: sharedBase })).text
		].join();
		expect(read).toContain('Exercise');
		expect(read).not.toMatch(/hush|48\.8771/u);
		expect(guest.ws.field(exercise)).toMatchObject({ fill: null, auto: false });
		expect(guest.ws.field(exercise)?.lookup).toEqual(
			role === 'editor' ? { provider: 'places', near: null, map: { city: 'f_city' } } : null
		);
	});
});

describe('an owner storing what the app never writes', () => {
	it('reaches no guest’s screen with it', async () => {
		await invite('viewer');
		const [view] = owner.ws.views(table);
		const clock = (data: Record<string, unknown>) =>
			Object.fromEntries(Object.keys(data).map((key) => [key, owner.hlc.tick()]));
		const raw = (rec: Pick<Rec, 'id' | 'kind'>, data: Record<string, unknown>): Rec =>
			({ ...rec, base, parent: table, data, clocks: clock(data) }) as Rec;
		await owner.send({
			push: [
				raw({ id: row, kind: 'row' }, { [exercise]: { a: 1 }, [weight]: 'x', [photo]: 5 }),
				raw({ id: weight, kind: 'field' }, { currency: 'nope', choices: [null, 5, { name: 1 }] }),
				raw(
					{ id: view.id, kind: 'view' },
					{
						config: {
							filters: [5, { field: weight, op: 'is', value: { toString: 1 } }],
							sort: 'x',
							hidden: 5,
							widths: 'x',
							colors: [null],
							totals: { [weight]: 'x' },
							agg: 'max(1) from x; select sum',
							anything: 'else'
						}
					}
				),
				raw({ id: 'f_x real); drop table x; --', kind: 'field' }, { name: 'sql', type: 'text' })
			]
		});

		await guest.sync();

		expect(guest.ws.get(row)?.data).toMatchObject({
			[exercise]: null,
			[weight]: null,
			[photo]: null
		});
		expect(guest.ws.field(weight)).toMatchObject({ currency: null, choices: [] });
		expect(guest.ws.view(view.id)?.config).toEqual({
			filters: [],
			widths: undefined,
			colors: [],
			totals: {}
		});
		expect(JSON.stringify([...guest.ws.records.values()])).not.toContain('drop table');
	});
});

describe('the most tables an account takes', () => {
	it('syncs, and no owner takes it past that', async () => {
		const tables = Array.from({ length: 201 }, (_, at) =>
			createTable(owner.ws, base, `Table ${at}`, [{ name: 'Name', type: 'text' }], () => [])
		);
		for (const { changes } of tables) owner.act(changes);
		await owner.sync();
		db.insert(shares)
			.values(
				tables.slice(0, 200).map(({ id }, at) => ({
					ownerId: owner.id,
					tableId: id,
					email: guest.email,
					guestId: guest.id,
					role: 'viewer' as const,
					createdAt: new Date(at)
				}))
			)
			.run();
		const last = tables[200].id;
		expect((await propose('viewer', guest.email, last)).status).toBe(200);
		expect((await guest.answer(guestBase(owner.id, last) as string)).status).toBe(409);

		await guest.sync();

		expect(guest.cursors.size).toBe(200);
		expect((await guest.send()).shared).toHaveLength(200);
	});
});

describe('an account that shares nothing', () => {
	it('sends and receives what it did before there were shares', async () => {
		const seen: string[] = [];
		const plain = await person('alone@example.com');
		const home = createBase(plain.ws, 'Mine');
		plain.act(home.changes);
		const answer = await plain.send({ push: [...plain.pending.values()] });
		seen.push(...Object.keys(answer));
		seen.push(...Object.keys(await plain.send()));

		expect([...new Set(seen)].toSorted()).toEqual([
			'mark',
			'now',
			'records',
			'refused',
			'rejected',
			'watermark',
			'whole'
		]);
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

	it.each([
		['viewer', true, /^this table is shared with the person to read only/u],
		['editor', undefined, /upload_url/u]
	] as const)('answers a %s who asks where to send a photo', async (role, isError, text) => {
		await invite(role);

		const answer = await guest.tool('add_photo', {
			base: sharedBase,
			type: 'image/png',
			size: PNG.length
		});

		expect(answer.isError).toBe(isError);
		expect(answer.text).toMatch(text);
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
