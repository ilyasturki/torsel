import type { ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { join } from 'node:path';

import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	insertRows,
	type FieldSpec
} from '../../src/lib/core/actions.ts';
import {
	cell,
	expect,
	freePort,
	mailedLink,
	nameTable,
	newAccount,
	newRowButton,
	openAgents,
	passwordSignIn,
	seed,
	serveBuild,
	tablePath,
	test,
	newRowFields,
	showRows,
	screens
} from './harness.ts';
import type { Account } from './harness.ts';

const BUILD = join(import.meta.dirname, '../../build/server');
const GOOGLE = process.env.TORSEL_TEST_GOOGLE ?? '';

/** One server, its two addresses: `localhost` is the one it had, `127.0.0.1` the one it moved to. */
type Site = {
	former: string;
	current: string;
	database: string;
	log: string;
	port: number;
	server: ChildProcess;
	/** Restarts with the address changed, as the switch in production does. */
	move: () => Promise<void>;
};

const moving = test.extend<{ site: Site }>({
	site: async ({ browserName }, use, info) => {
		void browserName;
		const port = await freePort();
		const former = `http://localhost:${port}`;
		const current = `http://127.0.0.1:${port}`;
		const database = info.outputPath('moved.sqlite3');
		const log = info.outputPath('moved.log');
		const env = {
			DATABASE_PATH: database,
			GOOGLE_CLIENT_ID: 'e2e-client',
			GOOGLE_CLIENT_SECRET: 'e2e-secret',
			TORSEL_GOOGLE_ISSUER: GOOGLE,
			TORSEL_PUBLIC_SIGNUP: '1'
		};
		const site: Site = {
			former,
			current,
			database,
			log,
			port,
			server: await serveBuild(BUILD, port, { ...env, ORIGIN: former, OLDER_ORIGINS: '' }, log),
			move: async () => {
				site.server.kill();
				await once(site.server, 'exit');
				site.server = await serveBuild(
					BUILD,
					port,
					{ ...env, ORIGIN: current, OLDER_ORIGINS: former },
					log
				);
			}
		};
		await use(site);
		site.server.kill();
	}
});

moving.skip(process.env.TORSEL_TEST_DEV === '1', 'the two addresses are served from a build');

type Answer = { status: number; headers: IncomingHttpHeaders; body: string };

/** Names any Host, which a browser never lets a caller do. */
function asHost(
	site: Site,
	host: string,
	path: string,
	options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<Answer> {
	return new Promise((resolve, reject) => {
		const sent = httpRequest(
			{
				host: '127.0.0.1',
				port: site.port,
				path,
				method: options.method ?? 'GET',
				headers: { ...options.headers, host }
			},
			(response) => {
				let body = '';
				response.on('data', (chunk) => (body += String(chunk)));
				response.on('end', () =>
					resolve({ status: response.statusCode ?? 0, headers: response.headers, body })
				);
			}
		);
		sent.on('error', reject);
		sent.end(options.body);
	});
}

async function addRow(page: Page, name: string): Promise<void> {
	await newRowButton(page).click();
	await newRowFields(page).getByLabel('Name', { exact: true }).fill(name);
	if (test.info().project.name === 'phone') {
		await newRowButton(page).click();
		await showRows(page);
	} else {
		await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
	}
	await expect(cell(page, name)).toBeVisible();
}

async function googleProfile(context: BrowserContext, email: string): Promise<void> {
	const profile = Buffer.from(JSON.stringify({ sub: email, email, email_verified: true })).toString(
		'base64url'
	);
	await context.addCookies([{ name: 'profile', value: profile, url: GOOGLE }]);
}

async function signedInAs(request: APIRequestContext, origin: string): Promise<string | undefined> {
	const response = await request.get(`${origin}/api/auth/session`);
	const { user } = (await response.json()) as { user: { id: string; email: string } | null };
	return user?.email;
}

async function apiSignIn(
	request: APIRequestContext,
	origin: string,
	account: Account
): Promise<void> {
	const response = await request.post(`${origin}/api/auth/login`, {
		data: { email: account.email, password: account.password, client: 'web' }
	});
	expect(response.status()).toBe(204);
}

/** Signed in, with a table of one row. */
async function withTable(page: Page, origin: string, account: Account): Promise<string> {
	await page.goto(`${origin}/app/login`);
	await passwordSignIn(page, account);
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);
	await addRow(page, 'Already there');
	return new URL(page.url()).pathname;
}

// A phone adds through the table's form: only a formless table keeps a new row in its sheet there.
async function dropForm(page: Page): Promise<void> {
	if (test.info().project.name !== 'phone') return;
	const sheet = page.getByRole('dialog');
	// The offer lies over the header: the tab is held by its event.
	await screens(page, 'Entry').dispatchEvent('contextmenu');
	await sheet.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(sheet).toHaveCount(0);
}

async function held(request: APIRequestContext, origin: string): Promise<string> {
	const response = await request.post(`${origin}/api/sync`, { data: { watermark: 0, push: [] } });
	return response.text();
}

type Grant = { clientId: string; access: string; refresh: string };

/** An agent's sign-in at one address, as Claude or ChatGPT do it, consent included. */
async function connect(page: Page, origin: string): Promise<Grant> {
	const request = page.context().request;
	const redirectUri = 'http://127.0.0.1:1/callback';
	const registered = await request.post(`${origin}/api/oauth/register`, {
		data: { client_name: 'Stub agent', redirect_uris: [redirectUri] }
	});
	const { client_id: clientId } = (await registered.json()) as { client_id: string };
	const verifier = randomBytes(32).toString('base64url');
	const query = new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: redirectUri,
		code_challenge: createHash('sha256').update(verifier).digest('base64url'),
		code_challenge_method: 'S256',
		scope: 'read write',
		resource: `${origin}/api/mcp`
	});
	await page.route(`${redirectUri}**`, (route) =>
		route.fulfill({ contentType: 'text/plain', body: 'back' })
	);
	await page.goto(`${origin}/oauth/authorize?${query}`);
	await page.getByRole('button', { name: 'Allow' }).click();
	await page.waitForURL(`${redirectUri}**`);
	const back = new URL(page.url()).searchParams;
	expect(back.get('iss')).toBe(origin);
	const traded = await request.post(`${origin}/api/oauth/token`, {
		form: {
			grant_type: 'authorization_code',
			code: back.get('code') ?? '',
			client_id: clientId,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			resource: `${origin}/api/mcp`
		}
	});
	expect(traded.status()).toBe(200);
	const tokens = (await traded.json()) as { access_token: string; refresh_token: string };
	return { clientId, access: tokens.access_token, refresh: tokens.refresh_token };
}

function mcp(request: APIRequestContext, origin: string, access: string) {
	return request.post(`${origin}/api/mcp`, {
		headers: { authorization: `Bearer ${access}`, accept: 'application/json, text/event-stream' },
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
	});
}

/** No screen publishes any more: what the API publishes is still served. */
async function publish(page: Page, origin: string): Promise<string> {
	let view: string | undefined;
	await expect
		.poll(async () => {
			const { records } = JSON.parse(await held(page.context().request, origin)) as {
				records: { id: string; kind: string; data: { type?: string } }[];
			};
			view = records.find((rec) => rec.kind === 'view' && (rec.data.type ?? 'grid') === 'grid')?.id;
			return view;
		})
		.toBeDefined();
	const answer = await page.context().request.post(`${origin}/api/publications`, {
		headers: { origin },
		data: { view }
	});
	expect(answer.ok(), 'publishing').toBe(true);
	return `/v/${((await answer.json()) as { token: string }).token}`;
}

moving(
	'after a move, the former address still signs in, writes, syncs, shows published views and serves agents',
	async ({ page, context, site }) => {
		const account = newAccount(site.database);
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		await addRow(page, 'Before the move');
		const table = page.url();
		const published = await publish(page, site.former);
		const grant = await connect(page, site.former);

		await site.move();

		await page.goto(table);
		await addRow(page, 'After the move');
		await expect.poll(() => held(context.request, site.former)).toContain('After the move');
		await expect(page).toHaveURL(new RegExp(`^${site.former}/app`, 'u'));
		expect((await context.request.get(`${site.former}/service-worker.js`)).status()).toBe(200);

		await page.goto(`${site.former}${published}`);
		await expect(page.getByText('After the move')).toBeVisible();
		await expect(page).toHaveURL(`${site.former}${published}`);

		expect((await mcp(context.request, site.former, grant.access)).status()).toBe(200);
		expect((await mcp(context.request, site.current, grant.access)).status()).toBe(200);
		const refreshed = await context.request.post(`${site.former}/api/oauth/token`, {
			form: {
				grant_type: 'refresh_token',
				refresh_token: grant.refresh,
				client_id: grant.clientId,
				resource: `${site.former}/api/mcp`
			}
		});
		expect(refreshed.status()).toBe(200);
		const { access_token: access } = (await refreshed.json()) as { access_token: string };
		expect((await mcp(context.request, site.former, access)).status()).toBe(200);

		// A new connection at either address is told about that address.
		for (const origin of [site.former, site.current]) {
			const metadata = await context.request.get(
				`${origin}/.well-known/oauth-protected-resource/api/mcp`
			);
			expect(await metadata.json()).toMatchObject({
				resource: `${origin}/api/mcp`,
				authorization_servers: [origin]
			});
		}
		await connect(page, site.former);

		const elsewhere = await context.browser()!.newContext();
		const login = await elsewhere.request.post(`${site.current}/api/auth/login`, {
			data: { email: account.email, password: account.password, client: 'web' }
		});
		expect(login.status()).toBe(204);
		expect(await held(elsewhere.request, site.current)).toContain('After the move');
		await elsewhere.close();
	}
);

moving(
	'the former address offers to continue on the new one once its rows are up, and only once',
	async ({ page, context, site }) => {
		const account = newAccount(site.database);
		const offer = page.getByText(`Torsel is now at ${new URL(site.current).host}`);
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		const table = new URL(page.url()).pathname;
		await expect(offer).toHaveCount(0);

		// An open page would log each sync that finds the server down.
		await page.goto('about:blank');
		await site.move();

		await page.route('**/api/sync', (route) => route.abort('internetdisconnected'));
		await page.goto(`${site.former}${table}`);
		await addRow(page, 'Still waiting');
		await expect(offer).toHaveCount(0);

		await page.unroute('**/api/sync');
		await page.reload();
		await expect(offer).toBeVisible();
		expect(await held(context.request, site.former)).toContain('Still waiting');
		await expect(page).toHaveURL(`${site.former}${table}`);

		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page).toHaveURL(`${site.current}${table}`);
		await expect(cell(page, 'Still waiting')).toBeVisible();
		await expect(offer).toHaveCount(0);

		const answered = page.waitForResponse(`${site.former}/api/sync`);
		await page.goto(`${site.former}${table}`);
		await answered;
		await expect(cell(page, 'Still waiting')).toBeVisible();
		await expect(offer).toHaveCount(0);

		// The one-time link is only for a browser still signed in at the former address.
		const ask = (origin: string, headers?: Record<string, string>) =>
			context.request.post(`${origin}/api/auth/move`, { data: { to: '/app' }, headers });
		expect((await ask(site.current)).status()).toBe(404);
		expect((await ask(site.former)).status()).toBe(200);
		const device = await context.request.post(`${site.former}/api/auth/login`, {
			data: { email: account.email, password: account.password, client: 'device', label: 'Phone' }
		});
		expect(device.status()).toBe(201);
		const { token } = (await device.json()) as { token: string };
		expect((await ask(site.former, { authorization: `Bearer ${token}` })).status()).toBe(404);
		await context.clearCookies();
		expect((await ask(site.former)).status()).toBe(401);
	}
);

moving(
	'Continue waits for what is typed and not saved, and says where it is',
	async ({ page, site }) => {
		const account = newAccount(site.database);
		const offer = `Torsel is now at ${new URL(site.current).host}`;
		await site.move();
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		await addRow(page, 'Already there');
		const table = new URL(page.url()).pathname;
		await page.goto(`${site.former}${table}/entry`);
		await expect(page.getByText(offer, { exact: true })).toBeVisible();
		const name = page.getByRole('main').getByLabel('Name', { exact: true });
		await name.fill('Half typed');

		const go = page.getByRole('button', { name: 'Continue', exact: true });
		await go.click();

		await expect(page.getByText(`${offer}. Not saved yet: Table 1`)).toBeVisible();
		await expect(page).toHaveURL(`${site.former}${table}/entry`);
		await expect(name).toHaveValue('Half typed');

		// In the form on a desktop, in the bottom bar on a phone.
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByText(offer, { exact: true })).toBeVisible();
		await go.click();
		await expect(page).toHaveURL(`${site.current}${table}/entry`);
	}
);

for (const emptied of [false, true]) {
	const draft = emptied ? 'a price typed then emptied' : 'a shop only picked';
	moving(`${draft} in a form does not hold Continue back`, async ({ page, site, playwright }) => {
		const account = newAccount(site.database);
		await site.move();
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await expect(page).toHaveURL(`${site.former}/app`);
		const request = await playwright.request.newContext({
			baseURL: site.former,
			storageState: await page.context().storageState()
		});
		const path = await seed(request, (ws, commit) => {
			const base = createBase(ws, 'Home');
			commit(base.changes);
			const shop: FieldSpec = {
				name: 'Shop',
				type: 'choice',
				choices: ['Market', 'Bakery'].map((name) => ({ name, color: null }))
			};
			const items = createTable(
				ws,
				base.id,
				'Items',
				[{ name: 'Item', type: 'text' }, shop],
				() => []
			);
			commit(items.changes);
			const [named, at] = items.fieldIds;
			commit(insertRows(ws, items.id, [{ [named]: 'Milk', [at]: 'Market' }]).changes);
			const buys = createTable(
				ws,
				base.id,
				'Buys',
				[
					{ name: 'Item', type: 'text' },
					{ name: 'Date', type: 'date' },
					shop,
					{ name: 'Price', type: 'number' }
				],
				() => []
			);
			commit(buys.changes);
			const [item, , where] = buys.fieldIds;
			const source = {
				field: item,
				table: items.id,
				name: named,
				where: { field: at, equals: where }
			};
			const entry = createView(ws, buys.id, {
				name: 'Shopping',
				type: 'entry',
				config: { source }
			});
			commit(entry.changes);
			return tablePath(buys.id, entry.id);
		});
		await request.dispose();

		await page.goto(`${site.former}${path}`);
		await page.getByRole('button', { name: 'Market' }).click();
		await expect(page.getByRole('button', { name: /^Milk/u })).toBeVisible();
		if (emptied) {
			await page.getByRole('button', { name: /^Milk/u }).click();
			const price = page.getByRole('textbox', { name: 'Price' });
			await price.fill('3');
			await price.fill('');
		}
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`^${site.current}/app/t/`, 'u'));
	});
}

moving(
	'with no sign-in link, the new address asks to sign in and then shows the same screen',
	async ({ page, site }) => {
		const account = newAccount(site.database);
		await site.move();
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		const table = new URL(page.url()).pathname;
		await page.route('**/api/auth/move', (route) => route.fulfill({ status: 404, body: '' }));

		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`^${site.current}/app/login`, 'u'));
		await passwordSignIn(page, account);
		await expect(page).toHaveURL(`${site.current}${table}`);
	}
);

moving('the former address’s settings name the new one to agents', async ({ page, site }) => {
	const account = newAccount(site.database);
	await site.move();
	await page.goto(`${site.former}/app/login`);
	await passwordSignIn(page, account);
	await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();

	await page.goto(`${site.former}/app/settings`);
	const agents = await openAgents(page);
	await expect(agents).toContainText(`${site.current}/api/mcp`);
	await expect(agents).not.toContainText(`${site.former}/api/`);
});

moving('a sync that fails under Continue is not called offline', async ({ page, site }) => {
	const account = newAccount(site.database);
	const offer = `Torsel is now at ${new URL(site.current).host}`;
	await site.move();
	await page.goto(`${site.former}/app/login`);
	await passwordSignIn(page, account);
	await expect(page.getByText(offer, { exact: true })).toBeVisible();

	// A refusal rather than a 500, which the harness holds against any test.
	await page.route('**/api/sync', (route) => route.fulfill({ status: 400, body: '' }));
	await page.getByRole('button', { name: 'Continue', exact: true }).click();

	await expect(page.getByText(`${offer}. Sync failed`, { exact: true })).toBeVisible();
	expect(new URL(page.url()).origin).toBe(site.former);
});

moving('the offer closed while Continue waits is not taken up', async ({ page, site }) => {
	const account = newAccount(site.database);
	const offer = page.getByText(`Torsel is now at ${new URL(site.current).host}`);
	await site.move();
	await page.goto(`${site.former}/app/login`);
	await passwordSignIn(page, account);
	await expect(offer).toBeVisible();

	const held = Promise.withResolvers<void>();
	await page.route('**/api/sync', async (route) => {
		await held.promise;
		await route.continue();
	});
	let asked = 0;
	page.on('request', (request) => {
		if (request.url().endsWith('/api/auth/move')) asked += 1;
	});
	const sent = page.waitForRequest('**/api/sync');
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await sent;
	await page.getByRole('button', { name: 'Close' }).click();
	const answered = page.waitForResponse('**/api/sync');
	held.resolve();
	await answered;
	await page.waitForTimeout(1000);

	expect(asked).toBe(0);
	await expect(offer).toHaveCount(0);
	expect(new URL(page.url()).origin).toBe(site.former);
});

moving('the offer, once closed, stays closed', async ({ page, site }) => {
	const account = newAccount(site.database);
	const offer = page.getByText(`Torsel is now at ${new URL(site.current).host}`);
	await site.move();
	await page.goto(`${site.former}/app/login`);
	await passwordSignIn(page, account);

	await page.getByRole('button', { name: 'Close' }).click();
	await expect(offer).toHaveCount(0);
	const answered = page.waitForResponse(`${site.former}/api/sync`);
	await page.reload();
	await answered;
	await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
	await expect(offer).toHaveCount(0);
});

moving('public pages move, and no other Host is believed', async ({ request, site }) => {
	await site.move();
	const former = new URL(site.former).host;

	for (const path of [
		'/',
		'/privacy',
		'/fr/terms',
		'/docs/api?x=1',
		'/robots.txt',
		'/sitemap.xml',
		'/llms.txt'
	]) {
		const moved = await asHost(site, former, path);
		expect(moved.status, path).toBe(308);
		expect(moved.headers.location, path).toBe(`${site.current}${path}`);
		expect(moved.headers['cache-control'], path).toBe('no-cache');
		expect((await request.get(`${site.current}${path}`)).status(), path).toBe(200);
	}
	for (const path of ['/app', '/api/health', '/favicon.svg']) {
		expect((await asHost(site, former, path)).status, path).toBe(200);
	}

	const doubled = await asHost(site, former, '//evil.example/privacy');
	expect(doubled.headers.location ?? site.current).toMatch(new RegExp(`^${site.current}`, 'u'));

	for (const host of ['evil.example', `localhost.evil.example:${site.port}`, 'localhost:1']) {
		expect((await asHost(site, host, '/privacy')).status, host).toBe(200);
		const metadata = await asHost(site, host, '/.well-known/oauth-protected-resource/api/mcp');
		expect(JSON.parse(metadata.body), host).toMatchObject({ resource: `${site.current}/api/mcp` });
		expect((await asHost(site, host, '/api/auth/session')).body, host).not.toContain('movedTo');
	}

	const atFormer = await asHost(site, former, '/api/auth/session');
	expect(JSON.parse(atFormer.body)).toMatchObject({ movedTo: site.current });
	const atCurrent = await asHost(site, new URL(site.current).host, '/api/auth/session');
	expect(atCurrent.body).not.toContain('movedTo');

	const form = (host: string, origin: string): Promise<Answer> =>
		asHost(site, host, '/api/auth/logout', {
			method: 'POST',
			headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }
		});
	expect((await form(former, site.former)).status).not.toBe(403);
	expect((await form(former, site.current)).status).toBe(403);
	expect((await form(former, 'https://evil.example')).status).toBe(403);
	expect((await form('evil.example', 'http://evil.example')).status).toBe(403);
});

moving(
	'Google sign-in started on the former address signs in there and at the new one',
	async ({ page, context, site }) => {
		await site.move();
		const email = `${randomBytes(8).toString('hex')}@e2e.test`;
		await googleProfile(context, email);

		await page.goto(`${site.former}/app/login`);
		await page.getByRole('link', { name: 'Continue with Google' }).click();

		await expect(page).toHaveURL(`${site.former}/app`);
		for (const origin of [site.former, site.current]) {
			const session = await context.request.get(`${origin}/api/auth/session`);
			expect(await session.json(), origin).toMatchObject({ user: { email } });
		}
	}
);

moving('with no former address, any Host is answered as before', async ({ site }) => {
	const former = new URL(site.former).host;
	const current = new URL(site.current).host;

	for (const host of [former, current, 'evil.example']) {
		expect((await asHost(site, host, '/privacy')).status, host).toBe(200);
		expect((await asHost(site, host, '/api/auth/session')).body, host).not.toContain('movedTo');
		const metadata = await asHost(site, host, '/.well-known/oauth-protected-resource/api/mcp');
		expect(JSON.parse(metadata.body), host).toMatchObject({ resource: `${site.former}/api/mcp` });
	}
});

moving(
	'Google sign-in at the former address leaves another account’s session at the new one',
	async ({ page, context, site }) => {
		const theirs = newAccount(site.database);
		const email = `${randomBytes(8).toString('hex')}@e2e.test`;
		await site.move();
		await apiSignIn(context.request, site.current, theirs);
		await googleProfile(context, email);

		await page.goto(`${site.former}/app/login`);
		await page.getByRole('link', { name: 'Continue with Google' }).click();
		await expect(page).toHaveURL(`${site.former}/app`);

		expect(await signedInAs(context.request, site.former)).toBe(email);
		expect(await signedInAs(context.request, site.current)).toBe(theirs.email);
	}
);

moving(
	'a tab whose browser changed account sends none of its rows into the other one',
	async ({ page, context, site }) => {
		moving.slow();
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		const table = await withTable(page, site.current, mine);
		await expect.poll(() => held(context.request, site.current)).toContain('Already there');
		const session = await context.request.get(`${site.current}/api/auth/session`);
		const { user } = (await session.json()) as { user: { id: string } };

		// Another tab, or a link, signs the browser in as someone else: this one is not told.
		await apiSignIn(context.request, site.current, theirs);
		await addRow(page, 'Mine alone');

		await expect(page.getByText('This device holds another account’s data')).toBeVisible();
		expect(await held(context.request, site.current)).not.toContain('Mine alone');
		const push = (data: object) =>
			context.request.post(`${site.current}/api/sync`, {
				data: { watermark: 0, push: [], ...data }
			});
		expect((await push({ owner: user.id })).status()).toBe(412);
		// An app installed before says nothing of whose rows it holds.
		expect((await push({})).status()).toBe(200);
		const fetched = await context.request.post(
			`${site.current}/api/blobs/b_abcdefabcdef/fetch?owner=${user.id}`,
			{ data: { url: 'https://example.com/a.png' }, headers: { origin: site.current } }
		);
		expect(fetched.status()).toBe(412);

		await apiSignIn(context.request, site.current, mine);
		await page.goto(`${site.current}${table}`);
		await expect.poll(() => held(context.request, site.current)).toContain('Mine alone');
	}
);

moving(
	'a sign-in mail asked at the former address opens the former address',
	async ({ page, site }) => {
		const account = newAccount(site.database);
		await site.move();
		await page.goto(`${site.former}/app/login`);
		await page.getByLabel('Email').fill(account.email);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await page.getByRole('button', { name: 'Email me a sign-in link' }).click();

		const link = await mailedLink(account.email, site.log);
		expect(new URL(link).origin).toBe(site.former);
		await page.goto(link);
		await expect(page).toHaveURL(`${site.former}/app`);
	}
);

moving(
	'signed out, the former address says once that its tables are only there',
	async ({ page, site }) => {
		moving.slow();
		const account = newAccount(site.database);
		const only = page.getByText('Your tables are only here. Sign in to take them along.');
		await site.move();
		await page.goto(`${site.former}/app`);
		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect(only).toHaveCount(0);

		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		await addRow(page, 'Never sent');
		await expect(only).toBeVisible();
		await page.getByRole('button', { name: 'Close' }).click();
		await expect(only).toHaveCount(0);
		await page.reload();
		await expect(cell(page, 'Never sent')).toBeVisible();
		await expect(only).toHaveCount(0);

		// Signing in there takes them along, as the message said.
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page.getByText('Table 1').first()).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`^${site.current}`, 'u'));
		await expect.poll(() => held(page.context().request, site.current)).toContain('Never sent');
	}
);

moving(
	'signed out with one change unsent, the former address says the change is only there, not the tables',
	async ({ page, context, site }) => {
		moving.slow();
		const account = newAccount(site.database);
		await page.goto(`${site.former}/app/login`);
		await passwordSignIn(page, account);
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		await addRow(page, 'Sent');
		await expect.poll(() => held(context.request, site.former)).toContain('Sent');

		await context.clearCookies();
		await addRow(page, 'Never sent');
		// Left first: an open page would log the restart.
		await page.goto('about:blank');
		await site.move();
		await page.goto(`${site.former}/app`);
		await expect(page.getByText('1 change is only here. Sign in to send it.')).toBeVisible();
		await expect(page.getByText('Your tables are only here')).toHaveCount(0);
	}
);

moving.describe('with the examples', () => {
	moving.use({ examples: true });

	moving('untouched examples are not told as tables only there', async ({ page, site }) => {
		await site.move();
		// The session's answer is what tells the page the address was left.
		const told = page.waitForResponse((response) => response.url().endsWith('/api/auth/session'));
		await page.goto(`${site.former}/app`);
		await told;
		await page
			.getByRole('main')
			.getByRole('link', { name: /^Rooms/u })
			.click();
		await expect(cell(page, 'Living room')).toBeVisible();
		await expect(page.getByText('Your tables are only here')).toHaveCount(0);
	});
});

moving.describe('in French', () => {
	moving.use({ locale: 'fr-FR' });

	moving('the word about tables left there leads to the sign-in', async ({ page, site }) => {
		await site.move();
		await page.goto(`${site.former}/app`);
		await page.getByRole('button', { name: 'Nouvelle table' }).first().click();
		await nameTable(page);

		const only = page.getByText('Tes tables sont seulement ici. Connecte-toi pour les emporter.');
		await expect(only).toBeVisible();
		await page.getByRole('status').getByRole('link', { name: 'Se connecter' }).click();
		await expect(page).toHaveURL(new RegExp(`^${site.former}/app/login`, 'u'));

		// The new address has no tables to speak of.
		await page.goto(`${site.current}/app`);
		await expect(page.getByRole('button', { name: 'Nouvelle table' }).first()).toBeVisible();
		await expect(only).toHaveCount(0);
	});
});

moving(
	'Continue waits for a text set aside, not for one emptied or left with a table gone',
	async ({ page, site }) => {
		moving.slow();
		const account = newAccount(site.database);
		const offer = `Torsel is now at ${new URL(site.current).host}`;
		await site.move();
		const table = await withTable(page, site.former, account);
		await expect(page.getByText(offer, { exact: true })).toBeVisible();

		await page.goto(`${site.former}${table}/entry`);
		const name = page.getByRole('main').getByLabel('Name', { exact: true });
		await name.fill('Never mind');
		await name.fill('');
		await page.evaluate(() => {
			const draft = JSON.stringify({ row: 'gone', field: 'gone', text: 'Orphan' });
			localStorage.setItem('torsel.draft.grid.gone', draft);
		});
		await page.reload();
		await expect(page.getByText(offer, { exact: true })).toBeVisible();

		// Typed in a cell by a page that died, over a value another device has changed since.
		const { records } = JSON.parse(await held(page.context().request, site.former)) as {
			records: { id: string; parent: string; kind: string; data: Record<string, unknown> }[];
		};
		const row = records.find((record) => Object.values(record.data).includes('Already there'))!;
		const field = Object.keys(row.data).find((key) => row.data[key] === 'Already there')!;
		await page.evaluate(
			([table, draft]) => localStorage.setItem(`torsel.draft.grid.${table}`, draft),
			[row.parent, JSON.stringify({ row: row.id, field, text: 'Half typed', over: 'Older value' })]
		);
		await page.goto(`${site.former}${table}`);
		await expect(cell(page, 'Already there')).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => Object.keys(localStorage)))
			.toContain(`torsel.draft.offer.${row.id}.${field}`);
		await page.reload();

		const go = page.getByRole('button', { name: 'Continue', exact: true });
		await go.click();
		await expect(page.getByText(`${offer}. Not saved yet: Table 1`)).toBeVisible();
		expect(new URL(page.url()).origin).toBe(site.former);
	}
);

moving(
	'a new row left open when the page goes is named by the offer, which shows it',
	async ({ page, site }) => {
		moving.slow();
		const account = newAccount(site.database);
		const offer = `Torsel is now at ${new URL(site.current).host}`;
		await site.move();
		await withTable(page, site.former, account);
		await expect.poll(() => held(page.context().request, site.former)).toContain('Already there');
		await dropForm(page);
		await typeRow(page, 'Half typed');
		await page.goto(`${site.former}/app`);

		await expect(page.getByText(`${offer}. Not saved yet: Table 1`)).toBeVisible();
		await page.getByRole('button', { name: 'Show', exact: true }).click();
		const sheet = page.getByRole('dialog');
		await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Half typed');
		await sheet.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByText(offer, { exact: true })).toBeVisible();
	}
);

moving('discarding the row the offer showed brings the offer back', async ({ page, site }) => {
	moving.slow();
	const account = newAccount(site.database);
	const offer = `Torsel is now at ${new URL(site.current).host}`;
	await site.move();
	await withTable(page, site.former, account);
	await expect.poll(() => held(page.context().request, site.former)).toContain('Already there');
	await dropForm(page);
	await typeRow(page, 'Half typed');
	await page.goto(`${site.former}/app`);

	await page.getByRole('button', { name: 'Show', exact: true }).click();
	await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toHaveValue(
		'Half typed'
	);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(page.getByText(offer, { exact: true })).toBeVisible();
});

moving('Continue waits for what was typed in the blank row of a table', async ({ page, site }) => {
	moving.slow();
	const account = newAccount(site.database);
	const offer = `Torsel is now at ${new URL(site.current).host}`;
	await site.move();
	await withTable(page, site.former, account);
	await expect(page.getByText(offer, { exact: true })).toBeVisible();
	await page.goto(`${site.former}/app`);
	await expect(page.getByText(offer, { exact: true })).toBeVisible();

	const { records } = JSON.parse(await held(page.context().request, site.former)) as {
		records: { id: string; parent: string; data: Record<string, unknown> }[];
	};
	const row = records.find((record) => Object.values(record.data).includes('Already there'))!;
	const field = Object.keys(row.data).find((key) => row.data[key] === 'Already there')!;
	await page.evaluate(
		([table, draft]) => localStorage.setItem(`torsel.draft.grid.${table}`, draft),
		[row.parent, JSON.stringify({ row: '', field, text: 'Half typed' })]
	);

	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByText(`${offer}. Not saved yet: Table 1`)).toBeVisible();
	expect(new URL(page.url()).origin).toBe(site.former);
});

/** A phone keeps a typed row in the table's form, one tap from its rows. */
async function openTyped(page: Page, url: string): Promise<void> {
	await page.goto(url);
	if (test.info().project.name === 'phone') await newRowButton(page).click();
}

async function typeRow(page: Page, name: string): Promise<void> {
	await newRowButton(page).click();
	await newRowFields(page).getByLabel('Name', { exact: true }).fill(name);
}

moving(
	'Continue leaves another account open at the new address until it is signed out',
	async ({ page, context, site }) => {
		moving.slow();
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		const their = await withTable(page, site.current, theirs);
		await expect.poll(() => held(context.request, site.current)).toContain('Already there');
		await typeRow(page, 'Theirs, half typed');

		await withTable(page, site.former, mine);
		const open = page.getByText(`${theirs.email} is signed in here`);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(open).toBeVisible();
		expect(await signedInAs(context.request, site.current)).toBe(theirs.email);

		await page.reload();
		await expect(open).toBeVisible();
		await page.getByRole('button', { name: 'Stay', exact: true }).click();
		await expect(page).toHaveURL(`${site.current}/app`);
		await openTyped(page, `${site.current}${their}`);
		await expect(newRowFields(page).getByLabel('Name', { exact: true })).toHaveValue(
			'Theirs, half typed'
		);

		const link = await context.request.post(`${site.former}/api/auth/move`, {
			data: { to: '/app' }
		});
		const { url } = (await link.json()) as { url: string };
		await page.goto(url);
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		const warned = page.getByRole('dialog', { name: 'Sign out?' });
		await expect(warned).toContainText('1 change not sent yet stays on this device.');
		expect(await signedInAs(context.request, site.current)).toBe(theirs.email);

		await warned.getByRole('button', { name: 'Sign out', exact: true }).click();
		await expect.poll(() => signedInAs(context.request, site.current)).toBe(mine.email);
		await expect(page.getByText('This device holds another account’s data')).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	}
);

moving(
	'a sign-in mail opened where another account is signed in leaves it until it signs out',
	async ({ page, context, site }) => {
		moving.slow();
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		const asked = await context.request.post(`${site.current}/api/auth/login-link`, {
			data: { email: mine.email, client: 'web' }
		});
		expect(asked.status()).toBe(200);
		const link = await mailedLink(mine.email, site.log);
		await withTable(page, site.current, theirs);
		await expect.poll(() => held(context.request, site.current)).toContain('Already there');

		const token = new URL(link).searchParams.get('token');
		const refused = await context.request.post(`${site.current}/api/auth/verify-link`, {
			data: { token }
		});
		expect(refused.status()).toBe(409);
		expect(await refused.json()).toMatchObject({ email: theirs.email });

		await page.goto(link);
		await expect(page.getByText(`${theirs.email} is signed in here`)).toBeVisible();
		expect(await signedInAs(context.request, site.current)).toBe(theirs.email);

		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await expect(page).toHaveURL(`${site.current}/app`);
		await expect.poll(() => signedInAs(context.request, site.current)).toBe(mine.email);
		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect(page.getByRole('gridcell', { name: 'Already there' })).toHaveCount(0);
	}
);

moving(
	'a row typed but not added waits for the account that typed it, unseen by another',
	async ({ page, context, site }) => {
		moving.slow();
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		const table = await withTable(page, site.current, mine);
		await expect.poll(() => held(context.request, site.current)).toContain('Already there');
		await typeRow(page, 'Half typed');

		await apiSignIn(context.request, site.current, theirs);
		await page.evaluate(() => window.dispatchEvent(new Event('online')));

		const others = page.getByText('This device holds another account’s data');
		await expect(others).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.reload();
		await expect(others).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.getByRole('button', { name: 'erase it' }).click();
		await expect(page.getByRole('dialog')).toContainText('1 change never sent will be lost.');
		await page.keyboard.press('Escape');

		await apiSignIn(context.request, site.current, mine);
		await openTyped(page, `${site.current}${table}`);
		await expect(newRowFields(page).getByLabel('Name', { exact: true })).toHaveValue('Half typed');
		// The form's Add sits outside its fields, the dialog's inside it.
		const from = test.info().project.name === 'phone' ? page : page.getByRole('dialog');
		await from.getByRole('button', { name: 'Add', exact: true }).click();
		await expect.poll(() => held(context.request, site.current)).toContain('Half typed');
		expect(await held(context.request, site.current)).toContain('Already there');
	}
);

moving(
	'no write is taken from a client holding another account’s data',
	async ({ page, context, site }) => {
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		await apiSignIn(context.request, site.current, mine);
		const session = await context.request.get(`${site.current}/api/auth/session`);
		const { user } = (await session.json()) as { user: { id: string } };
		const sent = page.waitForRequest((request) => request.headers()['x-torsel-owner'] === user.id);
		await page.goto(`${site.current}/app`);
		await sent;

		await apiSignIn(context.request, site.current, theirs);
		const headers = { 'x-torsel-owner': user.id, origin: site.current };
		for (const [method, path] of [
			['post', '/api/sync'],
			['post', '/api/ai/threads'],
			['post', '/api/ai/prompts'],
			['post', '/api/sources'],
			['post', '/api/connectors'],
			['post', '/api/auth/tokens'],
			['post', '/api/auth/password'],
			['delete', '/api/grants/anything'],
			['post', '/api/shares/t_abcdefabcdef']
		] as const) {
			const response = await context.request[method](`${site.current}${path}`, {
				headers,
				data: {}
			});
			expect(response.status(), path).toBe(412);
		}

		// An app installed before says nothing of whose data it holds.
		const older = await context.request.post(`${site.current}/api/auth/tokens`, {
			headers: { origin: site.current },
			data: { label: 'Older app', scope: 'read' }
		});
		expect(older.status()).toBe(201);
		const out = await context.request.post(`${site.current}/api/auth/logout`, { headers });
		expect(out.status()).toBe(204);
	}
);

moving.describe('in French, with another account open', () => {
	moving.use({ locale: 'fr-FR' });

	moving('the link page names it', async ({ page, context, site }) => {
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		await context.request.post(`${site.current}/api/auth/login-link`, {
			data: { email: mine.email, client: 'web' }
		});
		const link = await mailedLink(mine.email, site.log);
		await apiSignIn(context.request, site.current, theirs);

		await page.goto(link);
		await expect(page.getByText(`Le compte ${theirs.email} est ouvert ici`)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
		await page.getByRole('button', { name: 'Rester sur ce compte' }).click();
		await expect(page).toHaveURL(`${site.current}/app`);
		expect(await signedInAs(context.request, site.current)).toBe(theirs.email);
	});
});

moving(
	'what is typed is kept again once the other account signs out',
	async ({ page, context, site }) => {
		moving.slow();
		const mine = newAccount(site.database);
		const theirs = newAccount(site.database);
		await site.move();
		const table = await withTable(page, site.current, mine);
		await expect.poll(() => held(context.request, site.current)).toContain('Already there');
		await typeRow(page, 'Half typed');

		await apiSignIn(context.request, site.current, theirs);
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		await expect(page.getByText('This device holds another account’s data')).toBeVisible();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.waitForURL(`${site.current}/app/login`);

		await openTyped(page, `${site.current}${table}`);
		const name = newRowFields(page).getByLabel('Name', { exact: true });
		await expect(name).toHaveValue('Half typed');
		await name.fill('Typed signed out');
		await page.reload();
		await expect(name).toHaveValue('Typed signed out');
	}
);
