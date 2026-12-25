import names from '../../src/lib/i18n/names.ts';
import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { Hlc } from '../../src/lib/core/clock.ts';
import type { Change, Rec } from '../../src/lib/core/model.ts';
import { Workspace } from '../../src/lib/core/workspace.ts';
import type { UmamiHit } from './fake-umami.ts';
import { expect, freshEmail, mailTo, mint, RETRY_RESET, seedLifts, test } from './harness.ts';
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
