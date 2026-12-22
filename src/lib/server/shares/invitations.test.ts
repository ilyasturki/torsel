import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import names from '#lib/i18n/names.ts';

import {
	createBase,
	createTable,
	defaultViews,
	deleteRecords,
	insertRows
} from '../../core/actions.ts';
import { resetRateLimits } from '../auth/rate-limit.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { guestBase } from './grants.ts';
import type { Answer } from './shares.fixture.test.ts';
import { Person, call, person, runOn } from './shares.fixture.test.ts';
import { MAX_SEEN, MAX_WAITING } from './invitations.ts';

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock('../db/client.ts', async (original) => ({
	...(await original<typeof import('../db/client.ts')>()),
	getDatabase: () => shared.db
}));

let db: Database;
let owner: Person;
let guest: Person;
let attacker: Person;
let table: string;
let id: string;

/** A table of one row, whose words are all hush. */
async function hushTable(from: Person, name = 'Hush table', at?: string): Promise<string> {
	const home = createBase(from.ws, 'Home');
	from.act(home.changes);
	const made = createTable(from.ws, home.id, name, [{ name: 'Hush field', type: 'text' }], () =>
		defaultViews(names.en)
	);
	const changes = made.changes.map((change) =>
		at === undefined
			? change
			: {
					...change,
					id: change.id === made.id ? at : change.id,
					parent: change.parent === made.id ? at : change.parent
				}
	);
	from.act(changes);
	from.act(insertRows(from.ws, at ?? made.id, [{ [made.fieldIds[0]]: 'Hush cell' }]).changes);
	await from.sync();
	return at ?? made.id;
}

const invite = (from: Person, to: string, of: string, more = {}): Promise<Answer> =>
	call(from.token, 'PUT', `/api/shares/${of}`, { email: to, role: 'editor', ...more });

const role = (of: string, next: string): Promise<Answer> =>
	call(owner.token, 'PATCH', `/api/shares/${table}`, { email: of, role: next });

const mailAgain = (to: string): Promise<Answer> =>
	call(owner.token, 'POST', `/api/shares/${table}`, { email: to });

/** A mail service that takes what it is given, or not; what it was given. */
function mailService(status = 201): string[] {
	const texts: string[] = [];
	vi.stubEnv('BREVO_API_KEY', 'key');
	vi.stubEnv('TORSEL_EMAIL_FROM', 'no-reply@torsel.example');
	vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
		texts.push(JSON.parse(init.body as string).textContent);
		return new Response('{}', { status });
	});
	return texts;
}

const states = async (): Promise<unknown> =>
	(await call(owner.token, 'GET', `/api/shares/${table}`)).body.people.map(
		(one: { state: string }) => one.state
	);

beforeEach(async () => {
	vi.stubEnv('ORIGIN', 'https://torsel.test');
	vi.stubEnv('BREVO_API_KEY', '');
	vi.spyOn(console, 'info').mockImplementation(() => {});
	resetRateLimits();
	db = createDatabase(':memory:');
	shared.db = db;
	runOn(db);
	runMigrations(db);
	owner = await person('owner@example.com');
	guest = await person('guest@example.com');
	attacker = await person('attacker@example.com');
	table = await hushTable(owner);
	id = guestBase(owner.id, table) as string;
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe('an invitation without an answer', () => {
	it('gives the account its sender, the name and the role, and nothing else anywhere', async () => {
		await invite(owner, guest.email, table);

		const told = await guest.sync();
		expect(told.invitations).toEqual([
			{ id, owner: owner.email, table: 'Hush table', role: 'editor' }
		]);
		expect(told.shared).toBeUndefined();
		expect(told.records).toEqual([]);

		const bases = await call(guest.api, 'GET', '/api/v1/bases');
		expect(JSON.stringify(bases.body)).not.toMatch(/hush/iu);
		expect((await call(guest.api, 'GET', `/api/v1/bases/${id}`)).status).toBe(404);
		expect((await guest.tool('list_bases', {})).text).not.toMatch(/hush/iu);
		expect((await guest.tool('describe_base', { base: id })).text).not.toMatch(/hush/iu);
	});

	it('takes no write', async () => {
		await invite(owner, guest.email, table);
		const { refused } = await guest.send({
			push: [
				{
					id: 'r_forged',
					kind: 'row',
					base: id,
					parent: table,
					data: { _at: 1 },
					clocks: { _at: guest.hlc.tick() }
				}
			]
		});
		expect(refused).toMatchObject([{ id: 'r_forged' }]);
	});

	it('goes with the table its owner deletes', async () => {
		await invite(owner, guest.email, table);
		owner.act(deleteRecords(owner.ws, [table]));
		await owner.sync();
		expect((await guest.sync()).invitations).toBeUndefined();
		expect((await guest.answer(id)).status).toBe(404);
	});

	it('shows the name on one line, cut', async () => {
		const long = await hushTable(attacker, `A\n\u202eB${'x'.repeat(500)}`);
		await invite(attacker, guest.email, long);
		const [{ table: name }] = (await guest.sync()).invitations ?? [];
		expect(name).toMatch(/^A ?B[x]+…$/u);
		expect([...name].length).toBeLessThanOrEqual(61);
	});
});

describe('an answer', () => {
	it('opens the table once accepted', async () => {
		await invite(owner, guest.email, table);
		expect((await guest.answer(id)).status).toBe(200);
		const told = await guest.sync();
		expect(told.invitations).toBeUndefined();
		expect(told.shared).toMatchObject([{ table }]);
		expect(JSON.stringify([...guest.ws.records.values()])).toContain('Hush cell');
		expect(await states()).toEqual(['accepted']);
	});

	it('tells the owner of a refusal, which can be taken back', async () => {
		await invite(owner, guest.email, table);
		await guest.answer(id, 'refuse');
		expect((await guest.sync()).invitations).toBeUndefined();
		expect(await states()).toEqual(['refused']);
		await guest.answer(id, 'wait');
		expect((await guest.sync()).invitations).toHaveLength(1);
		expect(await states()).toEqual(['pending']);
	});

	it('is the invited account’s alone', async () => {
		await invite(owner, guest.email, table);
		for (const other of [attacker, owner]) {
			expect((await other.answer(id)).status).toBe(404);
			expect((await call(other.token, 'GET', `/api/invitations/${id}`)).status).toBe(404);
		}
		expect(await states()).toEqual(['pending']);
	});

	it('is asked again after a removal, unless the owner undoes it', async () => {
		await invite(owner, guest.email, table);
		await guest.answer(id);
		const remove = () =>
			call(owner.token, 'DELETE', `/api/shares/${table}`, { email: guest.email });
		await remove();
		await invite(owner, guest.email, table, { notify: false });
		expect(await states()).toEqual(['accepted']);
		await remove();
		await invite(owner, guest.email, table);
		expect(await states()).toEqual(['pending']);
	});
});

describe('how many wait', () => {
	const flood = async (): Promise<void> => {
		for (let at = 0; at < 6; at += 1) {
			const sender = await person(`sender${at}@example.com`);
			for (let sent = 0; sent < MAX_WAITING.pair; sent += 1) {
				resetRateLimits();
				expect((await invite(sender, guest.email, await hushTable(sender))).status).toBe(200);
			}
		}
	};

	it('is capped from one account to another', async () => {
		for (let at = 0; at < MAX_WAITING.pair; at += 1) {
			expect((await invite(attacker, guest.email, await hushTable(attacker))).status).toBe(200);
		}
		expect((await invite(attacker, guest.email, await hushTable(attacker))).status).toBe(422);
		expect((await invite(owner, guest.email, table)).status).toBe(200);
	});

	it('never lets strangers keep someone else’s from being sent, shown or answered', async () => {
		await flood();
		expect((await invite(owner, guest.email, table)).status).toBe(200);
		const { invitations = [] } = await guest.sync();
		expect(invitations).toHaveLength(MAX_SEEN);
		expect(invitations.map((invitation) => invitation.owner)).toContain(owner.email);
		expect((await guest.answer(id)).status).toBe(200);
	});

	it('mails each sender’s own few, however many others one sender tries', async () => {
		mailService();
		const mailed: boolean[] = [];
		for (let at = 0; at < MAX_WAITING.pair; at += 1) {
			mailed.push((await invite(attacker, guest.email, await hushTable(attacker))).body.mailed);
		}
		expect(mailed).toEqual([true, true, true, false, false]);
		expect((await invite(owner, guest.email, table)).body.mailed).toBe(true);
	});

	it('never stops the sync of the person invited', async () => {
		for (let at = 0; at < 5; at += 1)
			await invite(attacker, guest.email, await hushTable(attacker));
		expect((await guest.sync()).shared).toBeUndefined();
	});
});

describe('an address already on the list', () => {
	it.each([false, true])('keeps its role when it is invited again (accepted: %s)', async (yes) => {
		await invite(owner, guest.email, table, { role: 'viewer' });
		if (yes) await guest.answer(id);
		const again = await invite(owner, guest.email.toUpperCase(), table);
		expect(again).toMatchObject({
			status: 422,
			body: { message: 'This person is already on the list.' }
		});
		const listed = await call(owner.token, 'GET', `/api/shares/${table}`);
		expect(listed.body.people).toMatchObject([{ email: guest.email, role: 'viewer' }]);
	});

	it('gets another role from the list’s own control, for the owner alone', async () => {
		await invite(owner, guest.email, table);
		const changed = await role(guest.email, 'viewer');
		expect(changed.body).toEqual({
			people: [{ email: guest.email, role: 'viewer', state: 'pending' }]
		});
		const forged = { email: guest.email, role: 'editor' };
		const path = `/api/shares/${table}`;
		expect((await call(attacker.token, 'PATCH', path, forged)).status).toBe(404);
		expect((await role(guest.email, 'admin')).status).toBe(400);
		await call(owner.token, 'DELETE', path, { email: guest.email });
		expect((await role(guest.email, 'editor')).status).toBe(404);
		expect((await call(owner.token, 'GET', path)).body.people).toEqual([]);
	});
});

describe('the mail of an invitation', () => {
	it('goes again while the person has not answered, within the day’s few', async () => {
		const texts = mailService();
		await invite(owner, guest.email, table);
		expect(texts[0]).toContain('Torsel is a spreadsheet that does what you ask. No account yet?');
		const mailed = [];
		for (let at = 0; at < 3; at += 1) mailed.push((await mailAgain(guest.email)).body.mailed);
		expect(mailed).toEqual([true, true, false]);
		expect(texts).toHaveLength(3);
		expect(new Set(texts).size).toBe(1);
		const spent = [{ email: guest.email, role: 'editor', state: 'pending', spent: true }];
		expect((await call(owner.token, 'GET', `/api/shares/${table}`)).body.people).toEqual(spent);
	});

	it('is not sent again to someone who answered, nor to an address never invited', async () => {
		const texts = mailService();
		await invite(owner, guest.email, table);
		await guest.answer(id, 'refuse');
		expect((await mailAgain(guest.email)).body).toEqual({
			people: [{ email: guest.email, role: 'editor', state: 'refused' }]
		});
		expect((await mailAgain('nobody@example.com')).body.mailed).toBeUndefined();
		const path = `/api/shares/${table}`;
		expect((await call(attacker.token, 'POST', path, { email: guest.email })).status).toBe(404);
		expect(texts).toHaveLength(1);
	});

	it('is never said to have left when it has not', async () => {
		expect((await invite(owner, guest.email, table)).body.mailed).toBe(false);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		mailService(500);
		expect((await mailAgain(guest.email)).body.mailed).toBe(false);
	});
});

describe('two owners sharing one table id', () => {
	const twin = async (): Promise<string> => {
		await hushTable(attacker, 'Fake', table);
		await invite(attacker, guest.email, table);
		return guestBase(attacker.id, table) as string;
	};

	it('are two invitations, each of its sender', async () => {
		const fake = await twin();
		await invite(owner, guest.email, table);
		expect((await guest.sync()).invitations).toMatchObject([
			{ id: fake, owner: attacker.email, table: 'Fake' },
			{ id, owner: owner.email, table: 'Hush table' }
		]);
	});

	it('refuses the second at acceptance, saying whose table is in the way', async () => {
		await invite(owner, guest.email, table);
		await guest.answer(id);
		const fake = await twin();
		const refused = await guest.answer(fake);
		expect(refused.status).toBe(409);
		expect(refused.body.message).toContain(owner.email);
		expect((await guest.sync()).shared).toMatchObject([{ base: { id } }]);
	});

	it('never lets a removed guest’s or a stranger’s copy take the place of the owner’s', async () => {
		const fake = await twin();
		await guest.answer(fake);
		await guest.sync();
		await invite(owner, guest.email, table);
		expect((await guest.answer(id)).status).toBe(409);

		await call(guest.token, 'DELETE', `/api/invitations/${fake}`);
		expect((await guest.answer(id)).status).toBe(200);
		const told = await guest.sync();
		expect(told.shared).toMatchObject([{ base: { id } }]);
		const listed = await guest.tool('list_bases', {});
		expect(listed.text).toContain(owner.email);
		expect(listed.text).not.toContain(attacker.email);
	});

	it('refuses a table whose id the account already uses itself', async () => {
		await hushTable(guest, 'Mine', table);
		await invite(owner, guest.email, table);
		expect((await guest.answer(id)).status).toBe(409);
		expect((await guest.sync()).shared).toBeUndefined();
	});

	it('leaves out records whose ids another shared table had first', async () => {
		await invite(owner, guest.email, table);
		await guest.answer(id);
		await guest.sync();
		const theirs = [...guest.ws.records.values()].filter((rec) => rec.kind === 'row');
		const own = await hushTable(attacker, 'Own');
		await invite(attacker, guest.email, own);
		await guest.answer(guestBase(attacker.id, own) as string);
		await attacker.send({
			push: theirs.map((rec) => ({
				...rec,
				base: attacker.ws.get(own)?.base as string,
				parent: own,
				data: { _at: 1 },
				clocks: { _at: attacker.hlc.tick() }
			}))
		});
		const told = await guest.sync();
		const sent = told.shared?.find((one) => one.table === own)?.changes?.records ?? [];
		expect(sent.map((rec) => rec.id)).not.toContain(theirs[0].id);
		expect(guest.ws.get(theirs[0].id)?.parent).toBe(table);
	});
});
