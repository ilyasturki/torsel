import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import names from '#lib/i18n/names.ts';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows,
	updateRecord
} from '../../core/actions.ts';
import { PATH, SOURCE } from '../../core/access.ts';
import { formatClock, Hlc, parseClock } from '../../core/clock.ts';
import { IMAGE_TYPES } from '../../core/images.ts';
import type { Change, Rec, Value, ViewDef } from '../../core/model.ts';
import { isDeleted } from '../../core/model.ts';
import { deletedBy } from '../../core/shared.ts';
import { deleteUser, insertUser, issueToken } from '../auth/accounts.ts';
import { resetRateLimits } from '../auth/rate-limit.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { writeChanges } from '../db/records.ts';
import { blobs, users } from '../db/schema.ts';
import { guestBase } from './grants.ts';
import type { Answer } from './shares.fixture.test.ts';
import { PNG, Person, all, call, held, person, runOn, storedRec } from './shares.fixture.test.ts';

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

const restored = (id: string): Change => {
	const { kind, base: at, parent } = owner.ws.get(id) as Rec;
	return { id, kind, base: at, parent, set: { _del: null } };
};

beforeEach(async () => {
	vi.stubEnv('ORIGIN', 'https://torsel.test');
	resetRateLimits();
	mails = [];
	vi.spyOn(console, 'info').mockImplementation((line: unknown) => {
		mails.push(String(line));
	});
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
});

describe('sharing a table', () => {
	it('tells the owner’s devices which tables others can open, and only those', async () => {
		expect(await owner.sync()).not.toHaveProperty('sharedOut');
		await call(owner.token, 'PUT', `/api/shares/${table}`, { email: guest.email, role: 'viewer' });
		expect(await owner.sync()).not.toHaveProperty('sharedOut');
		await guest.answer(sharedBase);
		expect((await owner.sync()).sharedOut).toEqual([table]);
		expect(await guest.sync()).not.toHaveProperty('sharedOut');
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		expect(await owner.sync()).not.toHaveProperty('sharedOut');
	});

	it('tells the person by mail who shared what, with the link, once', async () => {
		const added = await invite('editor');
		expect(added).toMatchObject({
			status: 200,
			body: { people: [{ email: guest.email, role: 'editor', state: 'pending' }], mailed: false }
		});
		const sent = mails.filter((line) => line.includes(` to ${guest.email} `));
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain(
			`(link: https://torsel.test/app/login?to=${encodeURIComponent(`/app/invitation/${sharedBase}`)})`
		);

		const changed = await call(owner.token, 'PATCH', `/api/shares/${table}`, {
			email: guest.email,
			role: 'viewer'
		});
		expect(changed.body.people).toMatchObject([{ email: guest.email, role: 'viewer' }]);
		expect(mails.filter((line) => line.startsWith('[email]'))).toHaveLength(1);
		const listed = await call(owner.token, 'GET', `/api/shares/${table}`);
		expect(listed.body.people).toEqual([{ email: guest.email, role: 'viewer', state: 'accepted' }]);
	});

	it('refuses what cannot be shared, and to whom', async () => {
		expect((await invite('editor', owner.email)).status).toBe(422);
		expect((await invite('editor', 'not an address')).status).toBe(400);
		expect((await invite('admin')).status).toBe(400);
		expect((await invite('editor', guest.email, 't_nope')).status).toBe(404);
		expect((await invite('editor', guest.email, row)).status).toBe(404);

		const plans = createTable(
			owner.ws,
			base,
			'Plans',
			[{ name: 'Set', type: 'link', target: table }],
			() => defaultViews(names.en)
		);
		owner.act(plans.changes);
		await owner.sync();
		expect((await invite('editor', guest.email, plans.id)).status).toBe(422);
		expect(mails.filter((line) => line.startsWith('[email]'))).toEqual([]);
	});

	it('is the owner’s alone: neither a guest nor a stranger sees or changes who has it', async () => {
		await invite('editor');
		await guest.sync();
		for (const other of [guest, stranger]) {
			const path = `/api/shares/${table}`;
			expect((await call(other.token, 'GET', path)).status).toBe(404);
			const mine = { email: stranger.email, role: 'editor' };
			expect((await call(other.token, 'PUT', path, mine)).status).toBe(404);
			await call(other.token, 'DELETE', path, { email: owner.email });
		}
		await call(guest.token, 'DELETE', `/api/shares/${table}`, { email: stranger.email });
		await call(stranger.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		const listed = await call(owner.token, 'GET', `/api/shares/${table}`);
		expect(listed.body.people).toMatchObject([{ email: guest.email, role: 'editor' }]);
	});

	it('is left by a guest for themselves alone, without learning who else has it', async () => {
		await invite('editor');
		await invite('viewer', stranger.email);
		await guest.sync();

		const left = await call(guest.token, 'DELETE', `/api/invitations/${sharedBase}`);

		expect(left).toEqual({ status: 200, body: { ok: true } });
		expect((await guest.sync()).shared).toEqual([]);
		const listed = await call(owner.token, 'GET', `/api/shares/${table}`);
		expect(listed.body.people).toMatchObject([{ email: stranger.email, role: 'viewer' }]);
		expect(storedRec(owner, row)?.data[exercise]).toBe('Squat');
	});

	it('waits for an address without an account until it signs up and is verified', async () => {
		const late = 'late@example.com';
		expect((await invite('viewer', 'Late@Example.com')).body.people).toEqual([
			{ email: late, role: 'viewer', state: 'pending' }
		]);
		const user = insertUser(db, { email: late });
		const token = issueToken(db, user.id, 'Phone', 'device').token;
		const ask = () => call(token, 'POST', '/api/sync', { watermark: 0, push: [] });
		expect((await ask()).body.invitations).toBeUndefined();
		const open = () => call(token, 'GET', `/api/invitations/${sharedBase}`);
		expect((await open()).status).toBe(404);
		db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, user.id)).run();
		const told = (await ask()).body;
		expect(told.shared).toBeUndefined();
		expect(told.invitations).toMatchObject([{ id: sharedBase, table: 'Sets' }]);
		await call(token, 'POST', `/api/invitations/${sharedBase}`, { answer: 'accept' });
		expect((await ask()).body.shared).toMatchObject([{ table, base: { id: sharedBase } }]);
	});

	it('limits how many invitations one account mails', async () => {
		const answers: number[] = [];
		for (let at = 0; at < 32; at += 1) {
			answers.push((await invite('viewer', `person${at}@example.com`)).status);
		}
		expect(answers.filter((status) => status === 200)).toHaveLength(30);
		expect(answers.at(-1)).toBe(429);
	});

	it('forgets an invitation with the account it names or comes from', async () => {
		await invite('editor');
		deleteUser(db, guest.email);
		expect((await call(owner.token, 'GET', `/api/shares/${table}`)).body.people).toEqual([]);
		await invite('editor', stranger.email);
		deleteUser(db, owner.email);
		expect((await stranger.sync()).shared).toBeUndefined();
	});

	it('takes back a removal of an account deleted since as a new invitation', async () => {
		await invite('editor');
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		deleteUser(db, guest.email);
		const undo = { email: guest.email, role: 'editor', notify: false };
		const answer = await call(owner.token, 'PUT', `/api/shares/${table}`, undo);
		expect(answer.body.people).toMatchObject([{ email: guest.email, state: 'pending' }]);
	});
});

describe('two people in one table', () => {
	it('each see what the other wrote, and the rows stay in the owner’s account', async () => {
		await invite('editor');
		await guest.sync();
		expect(guest.ws.sharedBases()).toMatchObject([{ name: owner.email, role: 'editor' }]);
		expect(guest.ws.tables(sharedBase).map(({ name }) => name)).toEqual(['Sets']);
		expect(guest.ws.rows(table)).toHaveLength(1);

		const added = insertRows(guest.ws, table, [{ [exercise]: 'Bench', [weight]: 80 }]);
		guest.act(added.changes);
		guest.act(updateRecord(guest.ws, row, { [weight]: 105 }));
		owner.act(updateRecord(owner.ws, row, { [exercise]: 'Front squat' }));
		expect((await guest.sync()).refused).toEqual([]);
		await owner.sync();
		await guest.sync();

		for (const side of [owner, guest]) {
			const cells = side.ws.rows(table).map((rec) => [rec.data[exercise], rec.data[weight]]);
			expect(cells).toEqual([
				['Front squat', 105],
				['Bench', 80]
			]);
		}
		expect(storedRec(owner, added.ids[0])).toMatchObject({ base, parent: table });
		expect(held(guest).records.size).toBe(0);
	});

	it('gets an edit made offline for long, and only the later of two on one cell', async () => {
		await invite('editor');
		await guest.sync();
		guest.act(updateRecord(guest.ws, row, { [weight]: 90 }));
		owner.act(updateRecord(owner.ws, row, { [weight]: 95 }));
		await owner.sync();
		await guest.sync();
		expect(guest.ws.get(row)?.data[weight]).toBe(95);
		expect(storedRec(owner, row)?.data[weight]).toBe(95);
	});

	it('shares with several people at once, each in their own role', async () => {
		await invite('editor');
		await invite('viewer', stranger.email);
		await guest.sync();
		await stranger.sync();
		guest.act(updateRecord(guest.ws, row, { [weight]: 110 }));
		await guest.sync();
		await stranger.sync();
		expect(stranger.ws.get(row)?.data[weight]).toBe(110);
		stranger.act(updateRecord(stranger.ws, row, { [weight]: 1 }));
		const answer = await stranger.sync();
		expect(answer.refused).toEqual([{ id: row, keys: [weight] }]);
		expect(stranger.ws.get(row)?.data[weight]).toBe(110);
		expect(storedRec(owner, row)?.data[weight]).toBe(110);
	});

	it('leaves the devices of someone it is taken from, and refuses what they had not sent', async () => {
		await invite('editor');
		await guest.sync();
		guest.act(updateRecord(guest.ws, row, { [weight]: 1 }));
		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		const before = all(owner);
		const answer = await guest.sync();
		expect(answer.shared).toEqual([]);
		expect(answer.refused).toEqual([{ id: row, keys: expect.arrayContaining([weight]) }]);
		expect(all(owner)).toBe(before);
		expect((await guest.send()).shared).toBeUndefined();
	});

	it('is gone while its owner has it deleted, and back with it', async () => {
		await invite('editor');
		await guest.sync();
		owner.act(deleteRecords(owner.ws, [table]));
		await owner.sync();
		expect((await guest.sync()).shared).toEqual([]);
		owner.act([restored(table)]);
		await owner.sync();
		expect((await guest.send()).shared).toMatchObject([{ table }]);
	});

	it('names a row’s deletion after the guest who made it, until the owner brings it back', async () => {
		await invite('editor');
		await guest.sync();
		guest.act(deleteRecords(guest.ws, [row]));
		await guest.sync();
		await owner.sync();
		const gone = owner.ws.get(row) as Rec;
		expect(isDeleted(gone)).toBe(true);
		expect(deletedBy(gone)).toBe(guest.email);
		expect(gone.data[exercise]).toBe('Squat');

		owner.act([restored(row)]);
		await owner.sync();
		await guest.sync();
		expect(guest.ws.rows(table)).toHaveLength(1);
		owner.act(deleteRecords(owner.ws, [row]));
		await owner.sync();
		expect(deletedBy(storedRec(owner, row) as Rec)).toBeNull();
	});

	it('lets a guest undo a guest’s deletion, never the owner’s', async () => {
		await invite('editor');
		await guest.sync();
		const restore = () => forged(guest.hlc, row, { _del: null });
		guest.act(deleteRecords(guest.ws, [row]));
		await guest.sync();
		await guest.send({ push: [restore()] });
		expect(isDeleted(storedRec(owner, row) as Rec)).toBe(false);

		await owner.sync();
		owner.act(deleteRecords(owner.ws, [row]));
		await owner.sync();
		const answer = await guest.send({ push: [restore()] });
		expect(answer.refused).toEqual([{ id: row, keys: ['_del'] }]);
		expect(isDeleted(storedRec(owner, row) as Rec)).toBe(true);
	});
});

describe('what a guest is sent', () => {
	it('is the one table: nothing else of the base, and no trace of the source behind it', async () => {
		writeChanges(db, { user: owner.id, path: 'connector' }, held(owner), [
			...updateRecord(held(owner), table, {
				[SOURCE]: { kind: 'csv', name: 'hush-source', url: 'https://hush.example/feed?key=1' }
			}),
			...updateRecord(held(owner), exercise, { [PATH]: 'hush-path' })
		]);
		await invite('editor');
		const answers = [await guest.send(), await guest.sync(), await guest.send()];
		expect(JSON.stringify(answers)).not.toMatch(/hush|Money|Gym/u);
		expect(JSON.stringify(answers)).not.toContain(base);
		const ids = new Set([...guest.ws.records.values()].map((rec) => rec.parent));
		expect([...ids].toSorted()).toEqual(['', sharedBase, table].toSorted());
	});

	it('leaves out a link field added since, the formulas over it, and their cells', async () => {
		await invite('editor');
		await guest.sync();
		const added = {
			id: 'f_link1',
			kind: 'field' as const,
			base,
			parent: table,
			set: { name: 'hush-link', type: 'link', target: secret.table, _at: 1 }
		};
		owner.act([added, ...updateRecord(owner.ws, row, { f_link1: [secret.row] })]);
		await owner.sync();
		const answer = await guest.sync();
		expect(JSON.stringify(answer)).not.toContain('hush');
		expect(JSON.stringify(answer)).not.toContain(secret.row);
		expect(guest.ws.fields(table).map(({ name }) => name)).toEqual(['Exercise', 'Weight', 'Photo']);
	});

	it('does not name deleted records it never had', async () => {
		owner.act(deleteRecords(owner.ws, [row]));
		await owner.sync();
		await invite('viewer');
		await guest.sync();
		expect(guest.ws.get(row)).toBeUndefined();
	});
});

describe('a forged push', () => {
	beforeEach(async () => {
		await invite('editor');
		await guest.sync();
	});

	const refusedAll = async (rec: Rec, from = guest): Promise<void> => {
		const before = all(owner);
		const answer = await from.send({ push: [rec] });
		expect(answer.refused.map(({ id }) => id)).toEqual([rec.id]);
		expect(all(owner)).toBe(before);
		expect(JSON.stringify(answer)).not.toContain('hush');
	};

	it('never touches a record outside the table, whatever it says of itself', async () => {
		const clock = guest.hlc;
		const steal = { [secret.field]: 'mine' };
		await refusedAll(forged(clock, secret.row, steal));
		await refusedAll(forged(clock, secret.row, steal, { parent: secret.table }));
		await refusedAll(forged(clock, 'r_new1', { _at: 1, ...steal }, { parent: secret.table }));
		await refusedAll(forged(clock, secret.table, { name: 'mine' }, { kind: 'table' }));
		await refusedAll(forged(clock, base, { name: 'mine' }, { kind: 'base', parent: '' }));
		await refusedAll(forged(clock, sharedBase, { role: 'editor' }, { kind: 'base', parent: '' }));
	});

	it('never changes the table, its fields or its views, nor deletes them', async () => {
		const clock = guest.hlc;
		const view = guest.ws.views(table)[0].id;
		const child = { parent: table };
		await refusedAll(forged(clock, table, { name: 'x' }, { kind: 'table', parent: sharedBase }));
		await refusedAll(forged(clock, table, { _del: true }, { kind: 'table', parent: sharedBase }));
		await refusedAll(forged(clock, weight, { name: 'x' }, { kind: 'field', ...child }));
		await refusedAll(forged(clock, weight, { _del: true }, { kind: 'field', ...child }));
		await refusedAll(forged(clock, view, { config: {} }, { kind: 'view', ...child }));
		await refusedAll(forged(clock, view, { _del: true }, { kind: 'view', ...child }));
		await refusedAll(forged(clock, 'f_new1', { name: 'x', _at: 1 }, { kind: 'field', ...child }));
		await refusedAll(forged(clock, row, { [weight]: 1 }, { kind: 'field', ...child }));
	});

	it('is told no form source in another table, and saving the view keeps the owner’s', async () => {
		const view = owner.ws.views(table).find((one) => one.type === 'entry') as ViewDef;
		const elsewhere = { field: exercise, table: secret.table, name: secret.field };
		const set = (config: Record<string, Value>): Change => ({
			id: view.id,
			kind: 'view',
			base,
			parent: table,
			set: { config }
		});
		owner.act([set({ ...view.config, source: elsewhere } as unknown as Record<string, Value>)]);
		await owner.sync();
		await guest.sync();

		const seen = guest.ws.views(table).find((one) => one.id === view.id) as ViewDef;
		expect(seen.config).not.toHaveProperty('source');
		expect(JSON.stringify(seen)).not.toContain(secret.table);
		expect(JSON.stringify(seen)).not.toContain(secret.field);

		const saved = { ...seen.config, source: null } as unknown as Record<string, Value>;
		await guest.send({
			push: [forged(guest.hlc, view.id, { config: saved }, { kind: 'view', parent: table })]
		});

		const kept = held(owner)
			.views(table)
			.find((one) => one.id === view.id) as ViewDef;
		expect(kept.config).toMatchObject({ source: elsewhere });
	});

	it('is told a form source that stays in the shared table', async () => {
		const view = owner.ws.views(table).find((one) => one.type === 'entry') as ViewDef;
		const own = { field: exercise, table, name: exercise };
		owner.act([
			{
				id: view.id,
				kind: 'view',
				base,
				parent: table,
				set: { config: { ...view.config, source: own } as unknown as Record<string, Value> }
			}
		]);
		await owner.sync();
		await guest.sync();

		const seen = guest.ws.views(table).find((one) => one.id === view.id) as ViewDef;
		expect(seen.config).toMatchObject({ source: own });
	});

	it('never writes a key that is no cell, or a value no cell holds', async () => {
		const clock = guest.hlc;
		await refusedAll(forged(clock, row, { _by: 'someone@example.com' }));
		await refusedAll(forged(clock, row, { [secret.field]: 'x' }));
		await refusedAll(forged(clock, row, { [PATH]: 'x' }));
		await refusedAll(forged(clock, row, { _at: 5 }));
		await refusedAll(forged(clock, row, { [weight]: { deep: { object: 1 } } }));
		await refusedAll(forged(clock, row, { [photo]: [{ id: 'nope' }] as unknown as Value }));
		await refusedAll(forged(clock, 'r_new2', { _at: 'soon', [weight]: 1 }));
		await refusedAll(forged(clock, 'r_new3', { [weight]: 1 }));
		await refusedAll(forged(clock, 'not a row id', { _at: 1, [weight]: 1 }));
		await refusedAll({ ...forged(clock, row, {}), clocks: { [`${weight}/x`]: clock.tick() } });
		await refusedAll({ ...forged(clock, row, {}), clocks: { [weight]: clock.tick() } });
	});

	it('never writes a cell its source keeps, or adds a row to a table a source fills', async () => {
		writeChanges(db, { user: owner.id, path: 'connector' }, held(owner), [
			...updateRecord(held(owner), table, { [SOURCE]: { kind: 'csv' } }),
			...updateRecord(held(owner), exercise, { [PATH]: 'name' })
		]);
		const clock = guest.hlc;
		await refusedAll(forged(clock, row, { [exercise]: 'x' }));
		await refusedAll(forged(clock, 'r_new4', { _at: 1, [weight]: 1 }));
		const notes = await guest.send({ push: [forged(clock, row, { [weight]: 101 })] });
		expect(notes.refused).toEqual([]);
		expect(storedRec(owner, row)?.data[weight]).toBe(101);
	});

	it('gets nowhere from a stranger, or a viewer', async () => {
		const mine = () => forged(stranger.hlc, row, { [weight]: 1 });
		await refusedAll(mine(), stranger);
		await refusedAll(forged(stranger.hlc, 'r_new5', { _at: 1, [weight]: 1 }), stranger);
		await invite('viewer', stranger.email);
		await refusedAll(mine(), stranger);
		await refusedAll(forged(stranger.hlc, row, { _del: true }), stranger);
	});

	it('cannot slip into the owner’s account by naming their real base', async () => {
		const before = all(owner);
		const real = forged(guest.hlc, row, { [weight]: 1 }, { base });
		await guest.send({ push: [real] });
		expect(all(owner)).toBe(before);
	});

	it('has a clock from the future brought back, so the owner’s next edit wins', async () => {
		const ahead = formatClock(Date.now() + 86_400_000, 0, 'evil');
		const rec = { ...forged(guest.hlc, row, { [weight]: 1 }), clocks: { [weight]: ahead } };
		await guest.send({ push: [rec] });
		const kept = storedRec(owner, row)?.clocks[weight] ?? '';
		expect(parseClock(kept).wall).toBeLessThan(Date.now() + 60_000);
		await owner.sync();
		owner.act(updateRecord(owner.ws, row, { [weight]: 2 }));
		await owner.sync();
		expect(storedRec(owner, row)?.data[weight]).toBe(2);
	});

	it('cannot read a table by naming it in the request', async () => {
		const answer = await stranger.send({
			shares: { [table]: { watermark: 0 }, [secret.table]: { watermark: 0 } }
		});
		expect(answer.shared).toEqual([]);
		const asked = await guest.send({ shares: { [secret.table]: { watermark: 0 } } });
		expect(asked.shared?.map((share) => share.table)).toEqual([table]);
		expect(JSON.stringify(asked)).not.toContain('hush');
	});

	it('keeps an owner’s table from standing in for one of the guest’s', async () => {
		const mine = createBase(guest.ws, 'Mine');
		guest.act(mine.changes);
		guest.act([
			{
				id: secret.table,
				kind: 'table',
				base: mine.id,
				parent: mine.id,
				set: { name: 'Own', _at: 1 }
			}
		]);
		await guest.sync();
		await invite('editor', guest.email, secret.table);
		expect((await guest.send()).shared?.map((share) => share.table)).toEqual([table]);
	});
});

describe('images', () => {
	const id = '4bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a';

	const put = async (from: Person, into: string): Promise<Answer> => {
		const { createHash } = await import('node:crypto');
		const sha = createHash('sha256').update(PNG).digest('hex');
		return call(
			from.token,
			'POST',
			`/api/blobs/${into}/${sha}?size=${PNG.length}&offset=0`,
			PNG,
			'application/octet-stream'
		);
	};
	const get = (from: Person, into: string, image: string): Promise<Answer> =>
		call(from.token, 'GET', `/api/blobs/${into}/${image}`);

	it('count on the owner, and are read by a guest only once a row shows them', async () => {
		await invite('editor');
		const friend = await person('friend@example.com');
		await invite('viewer', friend.email);
		await friend.answer(sharedBase);
		await guest.sync();
		const { body } = await put(guest, sharedBase);
		expect(IMAGE_TYPES).toContain(body.ref.type);
		expect(db.select().from(blobs).all()).toMatchObject([{ userId: owner.id, baseId: base }]);
		expect((await get(friend, sharedBase, body.ref.id)).status).toBe(404);

		guest.act(updateRecord(guest.ws, row, { [photo]: [body.ref] }));
		expect((await guest.sync()).refused).toEqual([]);
		expect((await get(friend, sharedBase, body.ref.id)).status).toBe(200);
		expect((await get(owner, base, body.ref.id)).status).toBe(200);
		expect((await get(guest, base, body.ref.id)).status).toBe(404);
		expect((await get(stranger, sharedBase, body.ref.id)).status).toBe(404);
		expect((await get(guest, sharedBase, id)).status).toBe(404);

		await call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		expect((await get(guest, sharedBase, body.ref.id)).status).toBe(404);
	});

	it('are stored by neither a viewer nor a stranger', async () => {
		await invite('viewer');
		expect((await put(guest, sharedBase)).status).toBe(404);
		expect((await put(stranger, sharedBase)).status).toBe(404);
		const fetching = { url: 'https://example.com/a.png' };
		const path = `/api/blobs/${sharedBase}/fetch`;
		expect((await call(guest.token, 'POST', path, fetching)).status).toBe(404);
		expect(db.select().from(blobs).all()).toEqual([]);
	});
});

describe('the REST API and MCP', () => {
	const rows = (): string => `/api/v1/bases/${sharedBase}/tables/${table}/rows`;

	it('write the shared table in the owner’s account, by the same rules', async () => {
		await invite('editor');
		const made = await call(guest.api, 'POST', rows(), {
			rows: [{ Exercise: 'Row', Weight: 60 }]
		});
		expect(made.status).toBe(201);
		expect(storedRec(owner, made.body.rows[0].id)).toMatchObject({ base, parent: table });
		const tool = await guest.tool('update_rows', {
			base: sharedBase,
			table,
			updates: [{ id: row, values: { Weight: 120 } }]
		});
		expect(tool).toMatchObject({ isError: undefined });
		expect(storedRec(owner, row)?.data[weight]).toBe(120);
		const gone = await guest.tool('delete_rows', { base: sharedBase, table, ids: [row] });
		expect(gone.isError).toBeUndefined();
		expect(deletedBy(storedRec(owner, row) as Rec)).toBe(guest.email);
		expect(held(guest).records.size).toBe(0);
	});

	it('change nothing for a viewer or a stranger, nor any shape for an editor', async () => {
		await invite('viewer');
		const before = all(owner);
		const body = { rows: [{ Exercise: 'x' }] };
		expect((await call(guest.api, 'POST', rows(), body)).status).toBeGreaterThanOrEqual(400);
		expect((await call(stranger.api, 'POST', rows(), body)).status).toBe(404);
		expect((await call(stranger.api, 'GET', rows())).status).toBe(404);
		await invite('editor');
		const attempts: [string, Record<string, unknown>][] = [
			['add_field', { table, name: 'x', type: 'text' }],
			['update_field', { table, field: 'Weight', name: 'x' }],
			['rename', { table, name: 'x' }],
			['delete', { table }],
			['create_table', { name: 'x', fields: [{ name: 'a', type: 'text' }] }],
			['create_view', { table, name: 'x', type: 'grid' }],
			['add_rows', { table: secret.table, rows: [{ Secret: 'x' }] }]
		];
		for (const [name, args] of attempts) {
			const answer = await guest.tool(name, { base: sharedBase, ...args });
			expect(answer.isError, `${name}: ${answer.text}`).toBe(true);
			expect(answer.text).not.toContain('hush');
		}
		expect(all(owner)).toBe(before);
	});

	it('read the shared table alone, and tell two tables of one name apart by their owner', async () => {
		await invite('viewer');
		const mine = createBase(guest.ws, 'Mine');
		guest.act(mine.changes);
		guest.act(
			createTable(guest.ws, mine.id, 'Sets', [{ name: 'Lego', type: 'text' }], () =>
				defaultViews(names.en)
			).changes
		);
		await guest.sync();
		const listed = await guest.tool('list_bases', {});
		expect(listed.text).toContain(owner.email);
		expect(listed.text).toContain('Mine');
		expect(listed.text).not.toMatch(/Money|Gym/u);
		const read = await guest.tool('query', {
			base: sharedBase,
			sql: 'select "Exercise" from "Sets"'
		});
		expect(read.text).toContain('Squat');
		const peek = await guest.tool('query', { base: sharedBase, sql: 'select * from "Money"' });
		expect(peek.isError).toBe(true);
		const fed = await call(guest.api, 'GET', `/api/v1/changes?base=${sharedBase}`);
		expect(JSON.stringify(fed.body)).not.toMatch(/hush|Money/u);
	});
});

describe('an account that shares nothing', () => {
	it('exchanges the same bytes whether or not others share', async () => {
		const asks = async (): Promise<string> => {
			const url = { watermark: 0, push: [] };
			const { body } = await call(stranger.token, 'POST', '/api/sync', url);
			return JSON.stringify({ ...body, now: 0, mark: '' });
		};
		const mine = createBase(stranger.ws, 'Mine');
		stranger.act(mine.changes);
		await stranger.sync();
		const before = await asks();
		await invite('editor');
		await guest.sync();
		expect(await asks()).toBe(before);
		expect(Object.keys(JSON.parse(before)).toSorted()).toEqual(
			['mark', 'now', 'records', 'refused', 'rejected', 'watermark', 'whole'].toSorted()
		);
	});
});
