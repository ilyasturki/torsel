import names from '../../src/lib/i18n/names.ts';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as playwright } from '@playwright/test';
import type { APIRequestContext, Locator } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { Hlc } from '../../src/lib/core/clock.ts';
import type { Change, Rec } from '../../src/lib/core/model.ts';
import { Workspace } from '../../src/lib/core/workspace.ts';
import type { UmamiHit } from './fake-umami.ts';
import {
	expect,
	freePort,
	freshEmail,
	mailTo,
	mint,
	newAccount,
	RETRY_RESET,
	seed,
	seedLifts,
	serveBuild,
	tablePath,
	test,
	toastButton
} from './harness.ts';
import { SITE_HOST } from '../../src/lib/site/site.ts';

const UMAMI = process.env.TORSEL_TEST_UMAMI ?? '';
const GOOGLE = process.env.TORSEL_TEST_GOOGLE ?? '';
const LINKS = process.env.TORSEL_TEST_SOURCES ?? '';

const SERVER_EVENTS = new Set(['signup', 'table_created', 'rows_added']);

type Sent = { type: string; payload: Record<string, unknown> & { name: string; data: unknown } };

async function sentFor(request: APIRequestContext, account: string): Promise<Sent[]> {
	const response = await request.get(`${UMAMI}/__hits?account=${account}`);
	const hits = (await response.json()) as UmamiHit[];
	// The screens these pages open are counted too, on their own clock.
	return hits
		.map(({ body }) => JSON.parse(body) as Sent)
		.filter(({ payload }) => SERVER_EVENTS.has(payload.name));
}

async function accountId(request: APIRequestContext, token?: string): Promise<string> {
	const session = await request.get('/api/auth/session', {
		...RETRY_RESET,
		headers: token === undefined ? {} : { authorization: `Bearer ${token}` }
	});
	return ((await session.json()) as { user: { id: string } }).user.id;
}

/** What Umami got for this account, in no particular order, once there are `count` events. */
async function namesSent(request: APIRequestContext, account: string, count: number) {
	await expect.poll(async () => (await sentFor(request, account)).length).toBe(count);
	return (await sentFor(request, account))
		.map(({ payload }) => [payload.name, payload.data])
		.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

test('an email sign-up from the app counts once, with no email in it', async ({ request }) => {
	const email = freshEmail();
	const started = await request.post('/api/auth/signup', {
		data: { email, client: 'device', label: 'Pixel' }
	});
	const { claim } = (await started.json()) as { claim: string };
	const { code } = await mailTo(email);
	const verified = await request.post('/api/auth/verify-code', {
		data: { email, code, claim, client: 'device', label: 'Pixel' }
	});
	expect(verified.status()).toBe(201);
	const { token } = (await verified.json()) as { token: string };
	const account = await accountId(request, token);

	await expect.poll(async () => (await sentFor(request, account)).length).toBe(1);
	const response = await request.get(`${UMAMI}/__hits?account=${account}`);
	const [hit] = (await response.json()) as UmamiHit[];
	expect(hit.userAgent).toMatch(/^Mozilla\/5\.0 /u);
	expect(hit.body).not.toContain(email);
	expect(JSON.parse(hit.body)).toEqual({
		type: 'event',
		payload: {
			website: '5835393c-f7c8-4233-9adc-7a69a5205b2a',
			hostname: SITE_HOST,
			url: '/app',
			name: 'signup',
			data: { method: 'email', client: 'app', accountId: account }
		}
	});
});

test('a Google sign-up from the web counts as one', async ({ page }) => {
	const email = freshEmail();
	const profile = Buffer.from(JSON.stringify({ sub: email, email, email_verified: true }));
	await page
		.context()
		.addCookies([{ name: 'profile', value: profile.toString('base64url'), url: GOOGLE }]);
	await page.goto('/app/login');
	await page.getByRole('link', { name: 'Continue with Google' }).click();
	await expect(page).toHaveURL(/\/app$/u);

	const account = await accountId(page.request);
	expect(await namesSent(page.request, account, 1)).toEqual([
		['signup', { method: 'google', client: 'web', accountId: account }]
	]);
});

test('a synced table and its rows count once, and the same push again or an edit counts nothing', async ({
	context,
	account
}) => {
	void account;
	const { request } = context;
	const ws = new Workspace();
	const hlc = new Hlc('e2e');
	const stamp = (changes: Change[]): Rec[] =>
		changes.map((change) => ws.stamp(change, hlc.tick()).rec);
	const base = createBase(ws, 'Gym');
	const table = createTable(ws, base.id, 'Lifts', [{ name: 'Name', type: 'text' }], () =>
		defaultViews(names.en)
	);
	const push = [...stamp(base.changes), ...stamp(table.changes)];
	const squat = insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]);
	push.push(...stamp(squat.changes));
	push.push(...stamp(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Bench' }]).changes));
	const sync = async (records: Rec[]) => {
		const response = await request.post('/api/sync', {
			...RETRY_RESET,
			data: { watermark: 0, push: records }
		});
		expect(response.ok()).toBe(true);
	};
	const id = await accountId(request);

	await sync(push);
	await sync(push);
	expect(await namesSent(request, id, 2)).toEqual([
		['rows_added', { via: 'device', accountId: id }],
		['table_created', { via: 'device', accountId: id }]
	]);

	await sync(stamp(updateRecord(ws, squat.ids[0], { [table.fieldIds[0]]: 'Front squat' })));
	await sync(stamp(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Row' }]).changes));
	expect(await namesSent(request, id, 3)).toEqual([
		['rows_added', { via: 'device', accountId: id }],
		['rows_added', { via: 'device', accountId: id }],
		['table_created', { via: 'device', accountId: id }]
	]);
});

test('rows added through the REST API count as api', async ({ context, account }) => {
	void account;
	const { request } = context;
	await seedLifts(request);
	const id = await accountId(request);
	await namesSent(request, id, 2);

	const token = await mint(request);
	const added = await request.post('/api/v1/bases/Gym/tables/Lifts/rows', {
		headers: { authorization: `Bearer ${token}` },
		data: { rows: [{ Exercise: 'Deadlift' }] }
	});
	expect(added.status()).toBe(201);

	expect(await namesSent(request, id, 3)).toContainEqual([
		'rows_added',
		{ via: 'api', accountId: id }
	]);
});

test('a linked table counts as created, and the rows its connector fetches count nothing', async ({
	context,
	account
}) => {
	void account;
	const { request } = context;
	const key = randomUUID().slice(0, 8);
	const served = await request.post(`${LINKS}/__set?key=${key}`, {
		data: { '/movies.csv': { body: 'id,Title\n1,Alien\n2,Heat\n' } }
	});
	expect(served.ok()).toBe(true);
	const url = `${LINKS}/${key}/movies.csv`;
	const previewed = await request.post('/api/sources/preview', { data: { url } });
	const preview = (await previewed.json()) as {
		columns: unknown[];
		rows: string;
		suggested: Record<string, unknown>;
	};
	const { auth: _, ...suggested } = preview.suggested;
	const made = await request.post('/api/sources', {
		data: { ...suggested, url, rows: preview.rows || null, columns: preview.columns }
	});
	expect(made.status(), await made.text()).toBe(201);
	expect(((await made.json()) as { outcome: { added: number } }).outcome.added).toBe(2);
	const id = await accountId(request);

	await seedLifts(request);
	expect(await namesSent(request, id, 3)).toEqual([
		['rows_added', { via: 'device', accountId: id }],
		['table_created', { via: 'connector', accountId: id }],
		['table_created', { via: 'device', accountId: id }]
	]);
});

type Counted = { name: string; data: Record<string, unknown> };

async function counted(request: APIRequestContext, account: string): Promise<Counted[]> {
	const response = await request.get(`${UMAMI}/__hits?account=${account}`);
	const hits = (await response.json()) as UmamiHit[];
	return hits
		.map(({ body }) => (JSON.parse(body) as { payload: Counted }).payload)
		.filter(({ name }) => !SERVER_EVENTS.has(name));
}

const toldOf = async (request: APIRequestContext, account: string): Promise<string[]> =>
	(await counted(request, account)).map(({ name, data }) =>
		[name, data.from, data.how, data.action, data.reason, data.picker].filter(Boolean).join(' ')
	);

function seedPlaces(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Sorties');
		commit(base.changes);
		const places = createTable(
			ws,
			base.id,
			'Restos secrets',
			[
				{ name: 'Adresse', type: 'text' },
				{ name: 'Note', type: 'number' },
				{ name: 'Visite', type: 'date' }
			],
			() => defaultViews(names.en)
		);
		commit(places.changes);
		const form = createView(ws, places.id, { name: 'Saisie', type: 'entry', config: {} });
		commit(form.changes);
		return tablePath(places.id, form.id);
	});
}

test('a logging session is counted by kind, sent late when offline, and names nothing', async ({
	page,
	context,
	account
}) => {
	void account;
	const { request } = context;
	const path = await seedPlaces(request);
	const id = await accountId(request);
	const touch = test.info().project.name === 'phone';
	const press = (target: Locator): Promise<void> => (touch ? target.tap() : target.click());
	await page.goto(path);
	const address = page.getByRole('combobox', { name: 'Adresse' });
	const note = page.getByRole('textbox', { name: 'Note' });
	const add = page.getByRole('button', { name: 'Add', exact: true });

	const logged = async (name: string): Promise<void> => {
		await press(address);
		await address.fill(name);
		await press(note);
		await note.fill('4');
		await press(add);
	};

	await logged('Chez Gaston');
	await expect(toastButton(page, 'Undo')).toBeVisible();
	await press(toastButton(page, 'Undo'));

	await press(note);
	await note.fill('dix');
	await note.blur();
	// A second tap this soon after an Add counts as a double tap.
	await page.waitForTimeout(600);
	await add.click({ force: true });
	await note.fill('');

	await press(page.getByRole('button', { name: /^Visite:/u }));
	await page.keyboard.press('Escape');

	await expect
		.poll(() => toldOf(request, id))
		.toEqual(
			expect.arrayContaining([
				'screen_opened',
				'row_added form',
				'row_corrected form undone',
				'action_refused add unreadable',
				'picker_closed date'
			])
		);

	await context.setOffline(true);
	await logged('Le Bistrot caché');
	const addedRows = async (): Promise<number> =>
		(await toldOf(request, id)).filter((name) => name === 'row_added form').length;
	expect(await addedRows()).toBe(1);
	await context.setOffline(false);
	await expect.poll(addedRows).toBe(2);

	// Another launch: a form typed in and left.
	await page.goto(path);
	await press(address);
	await address.fill('jamais ajouté');
	await press(page.getByRole('link', { name: 'All tables' }));
	await expect.poll(() => toldOf(request, id)).toContain('form_left form');

	// A page closing never hears the answer to what it sent: the next launch must not send it again.
	const launches = async (): Promise<number> =>
		new Set((await counted(request, id)).map(({ data }) => data.session)).size;
	await page.goto(path);
	await expect(address).toBeVisible();
	await page.reload();
	await expect(address).toBeVisible();
	await page.reload();
	await expect.poll(launches).toBe(5);
	const sent = (await counted(request, id)).map(({ data }) => `${data.session} ${data.seq}`);
	expect(sent).toHaveLength(new Set(sent).size);

	const response = await request.get(`${UMAMI}/__hits?account=${id}`);
	const hits = (await response.json()) as UmamiHit[];
	const all = hits.map(({ body }) => body).join('\n');
	for (const private_ of ['Gaston', 'Bistrot', 'jamais', 'dix', 'Restos', 'restos', 'Adresse']) {
		expect(all).not.toContain(private_);
	}
	const events = await counted(request, id);
	expect(events.every(({ data }) => data.client === 'web')).toBe(true);
	const added = events.find(({ name }) => name === 'row_added');
	expect(added?.data.taps).toBeGreaterThan(0);

	const read = spawnSync('node', ['../../scripts/timeline.ts', '-'], {
		input: JSON.stringify(hits),
		encoding: 'utf8'
	});
	expect(read.status, read.stderr).toBe(0);
	expect(read.stdout).toContain('rows 2: taps');
	expect(read.stdout).toContain('refusals: add unreadable ×1');
	console.log(read.stdout);
});

test('the events address refuses strangers and keeps only what is on the list', async ({
	context,
	account,
	request
}) => {
	void account;
	const id = await accountId(context.request);
	const event = {
		name: 'picker_closed',
		at: Date.now(),
		seq: 1,
		session: 'abcdefgh',
		screen: 'form',
		data: { picker: 'date', label: 'Chez Gaston' }
	};
	const body = { client: 'web', version: '1.0.0', events: [event] };

	const stranger = await request.post('/api/events', { data: body });
	expect(stranger.status()).toBe(401);

	const post = (data: unknown) => context.request.post('/api/events', { ...RETRY_RESET, data });
	for (const bad of [
		{ ...body, client: 'cli' },
		{ ...body, version: 'Chez Gaston' },
		{ ...body, events: 'no' },
		{ ...body, events: Array.from({ length: 51 }, () => event) }
	]) {
		expect((await post(bad)).status()).toBe(400);
	}
	expect((await post({ ...body, pad: 'x'.repeat(40_000) })).status()).toBe(413);

	const answer = await post({
		...body,
		events: [
			{ ...event, name: 'row_renamed' },
			{ ...event, screen: 'restos-secrets' },
			{ ...event, data: { picker: 'Chez Gaston' } },
			event
		]
	});
	expect(await answer.json()).toEqual({ on: true });
	await expect.poll(async () => (await counted(context.request, id)).length).toBe(1);
	const [only] = await counted(context.request, id);
	expect(only.data).toMatchObject({ picker: 'date', screen: 'form', accountId: id });
	expect(JSON.stringify(only)).not.toContain('Gaston');
});

test('a server with no Umami says so and sends nothing', async () => {
	test.skip(test.info().project.name === 'phone', 'the server, not the screen');
	const port = await freePort();
	const database = join(mkdtempSync(join(tmpdir(), 'torsel-quiet-')), 'db.sqlite3');
	const server = await serveBuild('build/server', port, {
		DATABASE_PATH: database,
		ORIGIN: `http://127.0.0.1:${port}`,
		UMAMI_API_URL: ''
	});
	try {
		const account = newAccount(database);
		const api = await playwright.newContext({ baseURL: `http://127.0.0.1:${port}` });
		const signedIn = await api.post('/api/auth/login', {
			data: { ...account, client: 'web' }
		});
		expect(signedIn.status()).toBe(204);
		const answer = await api.post('/api/events', {
			headers: { origin: `http://127.0.0.1:${port}` },
			data: { client: 'web', version: '1.0.0', events: [] }
		});
		expect(await answer.json()).toEqual({ on: false });
		await api.dispose();
	} finally {
		server.kill();
	}
});
