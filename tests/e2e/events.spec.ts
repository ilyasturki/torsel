import names from '../../src/lib/i18n/names.ts';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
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
import { readEvent } from '../../src/lib/core/events.ts';
import type { Change, Rec } from '../../src/lib/core/model.ts';
import { Workspace } from '../../src/lib/core/workspace.ts';
import type { UmamiHit } from './fake-umami.ts';
import {
	cell,
	openRowButtons,
	counted,
	expect,
	freePort,
	freshEmail,
	mailTo,
	mint,
	newAccount,
	newRowButton,
	replayed,
	RETRY_RESET,
	SERVER_EVENTS,
	seed,
	seedLifts,
	serveBuild,
	tableMenu,
	tablePath,
	test,
	toastButton
} from './harness.ts';
import common from '../../src/lib/i18n/common.ts';
import { SITE_HOST } from '../../src/lib/site/site.ts';

const UMAMI = process.env.TORSEL_TEST_UMAMI ?? '';
const GOOGLE = process.env.TORSEL_TEST_GOOGLE ?? '';
const LINKS = process.env.TORSEL_TEST_SOURCES ?? '';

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
		const form = createView(ws, places.id, { name: 'Quick', type: 'entry', config: {} });
		commit(form.changes);
		return { form: tablePath(places.id, form.id), rows: tablePath(places.id) };
	});
}

test('a logging session is counted by kind, sent late when offline, and names nothing', async ({
	page,
	context,
	account
}) => {
	void account;
	const { request } = context;
	const { form: path } = await seedPlaces(request);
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
	// The row is kept and will sync: nothing was refused. Sharing needs the network, and says so.
	await tableMenu(page, 'Share');
	await expect(page.getByRole('dialog').getByText(common.en.offline)).toBeVisible();
	await page.keyboard.press('Escape');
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
	expect(await replayed(request, id)).toEqual([
		'screen_opened form',
		'row_added form',
		'row_corrected form undone',
		'action_refused add unreadable',
		'picker_closed date',
		'row_added form',
		'action_refused share offline',
		'screen_opened form',
		'form_left form',
		'screen_opened home',
		'screen_opened form',
		'screen_opened form',
		'screen_opened form'
	]);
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
	expect(read.stdout).toContain('pause before');
	expect(read.stdout).toContain('refusals: add unreadable ×1');
	console.log(read.stdout);
});

test('the entry clock waits for a field, and a deletion taken back is counted', async ({
	page,
	context,
	account
}) => {
	void account;
	const { request } = context;
	const { form: path } = await seedPlaces(request);
	const id = await accountId(request);
	const touch = test.info().project.name === 'phone';
	const press = (target: Locator): Promise<void> => (touch ? target.tap() : target.click());
	const address = page.getByRole('combobox', { name: 'Adresse' });
	const note = page.getByRole('textbox', { name: 'Note' });
	await page.clock.install();
	await page.goto(path);
	await expect(address).toBeVisible();

	await press(page.getByRole('banner').getByRole('button', { name: 'More' }));
	await page.keyboard.press('Escape');
	await page.clock.fastForward('01:30');
	await press(address);
	await address.fill('Chez Gaston');
	// Filled without a tap, which the open suggestions can intercept.
	await note.fill('4');
	await press(page.getByRole('button', { name: 'Add', exact: true }));

	await press(page.getByRole('main').getByRole('button', { name: /Chez Gaston/u }));
	await press(page.getByRole('button', { name: 'Delete', exact: true }));
	await press(toastButton(page, 'Undo'));
	await page.clock.fastForward(10_000);

	await expect
		.poll(() => toldOf(request, id))
		.toEqual(
			expect.arrayContaining([
				'row_added form',
				'row_corrected form deleted',
				'row_corrected form restored'
			])
		);
	const added = (await counted(request, id)).find(({ name }) => name === 'row_added');
	expect(added?.data.pause).toBeGreaterThanOrEqual(90);
	expect(added?.data.session).toMatch(/^[a-z0-9]{8}$/u);
});

test('in the grid the entry clock starts on the draft row', async ({ page, context, account }) => {
	void account;
	test.skip(test.info().project.name === 'phone', 'typed at the desk');
	const { request } = context;
	const { rows } = await seedPlaces(request);
	const id = await accountId(request);
	await page.clock.install();
	await page.goto(rows);
	await expect(page.getByRole('grid')).toBeVisible();

	await page.clock.fastForward('01:30');
	await page.getByRole('button', { name: 'New row' }).last().click();
	await page.clock.fastForward('00:40');
	await page.keyboard.type('Chez Gaston');
	await page.keyboard.press('Enter');
	await page.clock.fastForward(10_000);

	await expect.poll(() => toldOf(request, id)).toEqual(expect.arrayContaining(['row_added grid']));
	const added = (await counted(request, id)).find(({ name }) => name === 'row_added');
	expect(added?.data.seconds).toBeGreaterThanOrEqual(40);
});

test('a picker counts as closed only when nothing was picked in it', async ({
	page,
	context,
	account
}) => {
	void account;
	const { request } = context;
	const path = await seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const spots = createTable(ws, base.id, 'Spots', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(spots.changes);
		commit(insertRows(ws, spots.id, [{ [spots.fieldIds[0]]: 'Home' }]).changes);
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Name', type: 'text' },
				{
					name: 'Exercise',
					type: 'choice',
					choices: [
						{ name: 'Squat', color: 'amber' },
						{ name: 'Bench', color: 'orange' }
					]
				},
				{
					name: 'Gear',
					type: 'choices',
					choices: [
						{ name: 'Belt', color: 'amber' },
						{ name: 'Straps', color: 'orange' }
					]
				},
				{ name: 'Day', type: 'date' },
				{ name: 'Spot', type: 'link', target: spots.id }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [name, exercise, gear] = sets.fieldIds;
		commit(
			insertRows(ws, sets.id, [{ [name]: 'First', [exercise]: 'Squat', [gear]: ['Belt'] }]).changes
		);
		return tablePath(sets.id);
	});
	const id = await accountId(request);
	const touch = test.info().project.name === 'phone';
	const option = (name: string): Locator => page.getByRole('option', { name, exact: true });
	await page.goto(path);

	await openRowButtons(page).first().click();
	const sheet = page.getByRole('dialog', { name: 'First' });
	await sheet.getByRole('button', { name: 'Bench', exact: true }).click();
	await sheet.getByLabel('Day', { exact: true }).click();
	await page.getByRole('button', { name: 'Yesterday', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Yesterday', exact: true })).toHaveCount(0);
	await sheet.getByLabel('Spot', { exact: true }).click();
	await expect(option('Home')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(option('Home')).toHaveCount(0);
	await sheet.getByLabel('Day', { exact: true }).click();
	await expect(page.getByRole('button', { name: 'Yesterday', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Yesterday', exact: true })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	// Only a grid has cell editors.
	if (!touch) {
		await cell(page, 'Bench').dblclick();
		await option('Squat').click();
		await expect(cell(page, 'Squat')).toBeVisible();
		await cell(page, 'Belt').dblclick();
		await option('Straps').click();
		await page.keyboard.press('Escape');
		await expect(option('Straps')).toHaveCount(0);
		await cell(page, 'Squat').dblclick();
		await expect(option('Bench')).toBeVisible();
		await page.keyboard.press('Escape');
	}

	await expect
		.poll(async () => (await replayed(request, id)).filter((told) => told.startsWith('picker')))
		.toEqual([
			'picker_closed select',
			'picker_closed date',
			...(touch ? [] : ['picker_closed cell'])
		]);
});

test('a form counts as left only when something typed in it was never added', async ({
	page,
	context,
	account
}) => {
	void account;
	const { request } = context;
	const paths = await seedPlaces(request);
	const id = await accountId(request);
	const touch = test.info().project.name === 'phone';
	const press = (target: Locator): Promise<void> => (touch ? target.tap() : target.click());
	const note = page.getByRole('textbox', { name: 'Note' });
	const leave = async (): Promise<void> => {
		await press(page.getByRole('link', { name: touch ? /^All rows/u : 'All tables' }));
		await expect(note).toHaveCount(0);
		await page.goBack();
		await expect(note).toBeVisible();
	};
	await page.goto(paths.form);

	await press(note);
	await leave();

	await page.getByRole('combobox', { name: 'Adresse' }).fill('Chez Gaston');
	await note.fill('4');
	await press(page.getByRole('button', { name: 'Add', exact: true }));
	await expect(toastButton(page, 'Undo')).toBeVisible();
	await leave();

	// A reload runs no teardown, as a killed app runs none.
	await note.fill('5');
	await page.reload();
	await expect(note).toBeVisible();

	// Leaving the reloaded form is what tells it was left.
	await page.goto(paths.rows);
	// A phone's new rows go to the form: only a desk has the sheet to leave.
	if (!touch) {
		const sheet = page.getByRole('dialog', { name: 'New row' });
		await newRowButton(page).click();
		await expect(sheet).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await newRowButton(page).click();
		await sheet.getByRole('textbox', { name: 'Note' }).fill('6');
		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: 'Discard', exact: true }).click();
		await expect(sheet).toHaveCount(0);
		await expect.poll(() => replayed(request, id)).toContain('form_left sheet');
	}

	await expect
		.poll(async () =>
			(await replayed(request, id)).filter((told) => /^(form_left|row_added)/u.test(told))
		)
		.toEqual(['row_added form', 'form_left form', ...(touch ? [] : ['form_left sheet'])]);
});

test('every script our build ships can be named as the place of an error', () => {
	test.skip(test.info().project.name === 'phone', 'the build, not the screen');
	const scripts = readdirSync('../../build', { recursive: true, encoding: 'utf8' }).filter(
		(file) => file.includes('_app/immutable/') && file.endsWith('.js')
	);
	expect(scripts.length).toBeGreaterThan(20);
	const dropped = scripts.filter(
		(file) =>
			readEvent({
				name: 'script_error',
				at: 0,
				seq: 0,
				session: 'abcdefgh',
				screen: 'form',
				data: { kind: 'TypeError', place: `${file.split('/').at(-1)}:1:2` }
			}) === null
	);
	expect(dropped).toEqual([]);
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
		{ ...body, version: 'Chez-Gaston' },
		{ ...body, version: '1.0.0-gaston' },
		{ ...body, events: 'no' },
		{ ...body, events: Array.from({ length: 51 }, () => event) }
	]) {
		expect((await post(bad)).status()).toBe(400);
	}
	expect((await post({ ...body, pad: 'x'.repeat(40_000) })).status()).toBe(413);

	const failed = (place: string) => ({
		...event,
		name: 'script_error',
		data: { kind: 'TypeError', place }
	});
	const answer = await post({
		...body,
		events: [
			{ ...event, name: 'row_renamed' },
			{ ...event, screen: 'restos-secrets' },
			{ ...event, data: { picker: 'Chez Gaston' } },
			{ ...event, session: 'gaston' },
			{ ...event, session: 'chezgaston' },
			failed('chez-gaston.js:1:2'),
			failed('Chez_Gaston.svelte:1:2'),
			event,
			failed('B4FC1tuH.js:1:2045')
		]
	});
	expect(await answer.json()).toEqual({ on: true });
	await expect.poll(async () => (await counted(context.request, id)).length).toBe(2);
	const kept = await counted(context.request, id);
	expect(kept[0].data).toMatchObject({ picker: 'date', screen: 'form', accountId: id });
	expect(kept[1].data).toMatchObject({ kind: 'TypeError', place: 'B4FC1tuH.js:1:2045' });
	expect(JSON.stringify(kept)).not.toMatch(/gaston/iu);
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
