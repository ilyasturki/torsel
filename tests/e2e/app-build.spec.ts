import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { BrowserContext, Page } from '@playwright/test';

import { createBase, createTable, insertRows } from '../../src/lib/core/actions.ts';
import { Hlc } from '../../src/lib/core/clock.ts';
import type { Change, Rec } from '../../src/lib/core/model.ts';
import { Workspace } from '../../src/lib/core/workspace.ts';

import home from '../../src/lib/i18n/home.ts';
import names from '../../src/lib/i18n/names.ts';
import shell from '../../src/lib/i18n/shell.ts';

import type { Account } from './harness.ts';
import {
	expect,
	freshEmail,
	mailTo,
	newAccount,
	openTable,
	passwordField,
	passwordSignIn,
	RETRY_RESET,
	test,
	nameTable,
	replayed
} from './harness.ts';

const SERVER = process.env.TORSEL_TEST_APP_SERVER ?? '';

async function connectAndSignIn(page: Page, account: Account): Promise<void> {
	await page.goto('/app/settings');
	await page.getByLabel('Server address').fill(SERVER);
	await page.getByRole('button', { name: 'Connect' }).click();
	await page.getByRole('link', { name: 'Sign in', exact: true }).click();
	await passwordSignIn(page, account);
	await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

function deviceHeaders(page: Page): Promise<{ authorization: string }> {
	return page
		.evaluate(() => localStorage.getItem('torsel.token'))
		.then((token) => ({ authorization: `Bearer ${token}` }));
}

async function revokeDevice(page: Page, context: BrowserContext): Promise<void> {
	const headers = await deviceHeaders(page);
	const listed = await context.request.get(`${SERVER}/api/auth/tokens`, {
		...RETRY_RESET,
		headers
	});
	const tokens: { id: string; kind: string }[] = await listed.json();
	const device = tokens.find((token) => token.kind === 'device');
	const revoked = await context.request.delete(`${SERVER}/api/auth/tokens/${device?.id}`, {
		...RETRY_RESET,
		headers: { ...headers, 'content-type': 'application/json' }
	});
	expect(revoked.ok()).toBe(true);
}

test('a phone with no server stays silent and keeps its data', async ({ page }) => {
	await page.goto('/app');
	await expect(page.getByText(home.en.noTablesApp, { exact: true })).toBeVisible();
	const main = page.locator('main');
	await expect(main.getByRole('link')).toHaveText([home.en.signIn]);
	await expect(main.getByRole('link').first()).toHaveAttribute('href', '/app/login?to=%2Fapp');
	await expect(main.getByRole('button')).toHaveText([home.en.newTable, home.en.importFile]);
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);
	expect(
		await page.evaluate(() =>
			navigator.serviceWorker.getRegistrations().then((found) => found.length)
		),
		'its files are already local: no worker'
	).toBe(0);

	await page.goto('/app/settings');
	await expect(page.getByLabel('Server address')).toHaveAttribute(
		'placeholder',
		'https://torsel.example.com'
	);
	await expect(page.getByRole('button', { name: 'Erase for good' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);
	await expect(
		page.getByRole('link', { name: 'Back' }),
		'home, coming from nowhere'
	).toHaveAttribute('href', '/app');
	await expect(page.getByText('Torsel 0.0.0')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Manage' })).toHaveCount(0);

	await page.waitForTimeout(2000);
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('the assistant stays hidden until signed in, a server connected or not', async ({ page }) => {
	await page.goto('/app/settings');
	await expect(page.getByLabel('Server address')).toBeVisible();
	await expect(page.getByRole('button', { name: /^Ask/u })).toHaveCount(0);

	await page.getByLabel('Server address').fill(SERVER);
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Ask/u })).toHaveCount(0);
});

test('the first screen of a phone on a server offers to sign in', async ({ page }) => {
	await page.goto('/app/settings');
	await page.getByLabel('Server address').fill(SERVER);
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();

	await page.goto('/app');
	await page.getByRole('link', { name: 'Sign in', exact: true }).click();
	await passwordSignIn(page, newAccount());
	await expect(page).toHaveURL(/\/app$/u);
});

test('a wrong server address reads in plain words', async ({ page }) => {
	await page.goto('/app/settings');
	await page.getByLabel('Server address').fill('http://127.0.0.1:9');
	await page.route('http://127.0.0.1:9/**', (route) => route.abort('internetdisconnected'));
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByRole('alert')).toHaveText('Can’t reach this server.');
});

test('the server section collapses once connected, and data reaches the server', async ({
	page,
	context
}) => {
	const account = newAccount();
	await page.goto('/app');
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);

	await connectAndSignIn(page, account);

	await expect(page.getByText(SERVER, { exact: true })).toBeVisible();
	await expect(page.getByLabel('Server address')).toBeHidden();
	await page.getByRole('button', { name: 'Change' }).click();
	await expect(page.getByLabel('Server address')).toBeVisible();

	const headers = await deviceHeaders(page);
	await expect
		.poll(async () => {
			const response = await context.request.post(`${SERVER}/api/sync`, {
				...RETRY_RESET,
				headers,
				data: { watermark: 0, push: [] }
			});
			return JSON.stringify(await response.json());
		})
		.toContain('Table 1');
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('another server gets no key, and coming back finds the account', async ({ page }) => {
	const account = newAccount();
	await connectAndSignIn(page, account);
	// The same machine by another name, which the app cannot know.
	const other = SERVER.includes('localhost')
		? SERVER.replace('localhost', '127.0.0.1')
		: SERVER.replace('127.0.0.1', 'localhost');
	const keys: (string | undefined)[] = [];
	page.on('request', (request) => {
		if (request.url().startsWith(other)) keys.push(request.headers().authorization);
	});
	const connect = async (from: string, to: string): Promise<void> => {
		await expect(page.getByText(from, { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Change' }).click();
		await page.getByLabel('Server address').fill(to);
		await page.getByRole('button', { name: 'Connect', exact: true }).click();
		await expect(page.getByText(to, { exact: true })).toBeVisible();
	};

	await connect(SERVER, other);
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(page.getByText(account.email)).toHaveCount(0);
	expect(keys.length).toBeGreaterThan(0);
	expect(keys.filter(Boolean)).toEqual([]);

	await connect(other, SERVER);
	await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	await expect(page.getByText(account.email)).toBeVisible();
});

test('an older server put back while the app stays open is synced with again', async ({
	page,
	context,
	pageErrors
}) => {
	await connectAndSignIn(page, newAccount());
	const headers = await deviceHeaders(page);
	const named = page.waitForRequest((request) => 'x-torsel-owner' in request.headers());
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await named;

	// The older server: its preflight refuses the header, and it says nothing of taking it.
	await page.route(`${SERVER}/api/**`, async (route) => {
		if ('x-torsel-owner' in route.request().headers()) return route.abort('failed');
		if (!route.request().url().endsWith('/api/auth/session')) return route.continue();
		const response = await route.fetch();
		const { takesOwner: _, ...older } = await response.json();
		await route.fulfill({ response, json: older });
	});
	// Without leaving the page: a reload would ask who it is first, and never send the header.
	await page.getByRole('link', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'New table' }).first().click();
	await page.getByRole('dialog').getByRole('textbox').fill('TEST rollback');
	await page.getByRole('dialog').getByRole('textbox').press('Enter');
	const status = page.getByRole('status').filter({ hasText: 'to send' });
	await expect(status).toContainText('to send');
	// The next try, the minute's own brought forward.
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(status).toHaveCount(0);

	await expect
		.poll(async () => {
			const response = await context.request.post(`${SERVER}/api/sync`, {
				...RETRY_RESET,
				headers,
				data: { watermark: 0, push: [] }
			});
			return JSON.stringify(await response.json());
		})
		.toContain('TEST rollback');
	// What the older server refused is logged by the browser itself.
	pageErrors.splice(
		0,
		pageErrors.length,
		...pageErrors.filter((one) => !one.includes('ERR_FAILED'))
	);
});

test('a revoked device asks to sign in again and shows no e-mail', async ({ page, context }) => {
	const account = newAccount();
	await connectAndSignIn(page, account);

	await revokeDevice(page, context);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

	await expect(page.getByRole('status')).toContainText('Session expired');
	await expect(page.getByText(account.email)).toHaveCount(0);

	await page.getByRole('link', { name: 'sign in again' }).click();
	await passwordSignIn(page, account);
	await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('signing out on a phone ends its session on the server', async ({ page, context }) => {
	const account = newAccount();
	await connectAndSignIn(page, account);
	const headers = await deviceHeaders(page);

	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByText(account.email)).toHaveCount(0);

	const session = await context.request.get(`${SERVER}/api/auth/session`, {
		...RETRY_RESET,
		headers
	});
	expect(await session.json()).toMatchObject({ user: null });
});

test('a boot with the server out of reach retries when the network returns', async ({ page }) => {
	const account = newAccount();
	await connectAndSignIn(page, account);

	const session = `${SERVER}/api/auth/session`;
	await page.route(session, (route) => route.abort('internetdisconnected'));
	await page.reload();
	await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible();
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);

	await page.unroute(session);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect(page.getByText(account.email)).toBeVisible();
});

test('the login screen picks a server, then signs in by emailed code', async ({ page }) => {
	const account = newAccount();

	await page.goto('/app/login?to=%2Fapp%2Fsettings');
	await page.getByLabel('Server address').fill(SERVER);
	await page.getByRole('button', { name: 'Connect' }).click();

	await expect(page.getByText(`Server: ${SERVER}`)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute(
		'href',
		`${SERVER}/terms`
	);

	await page.getByLabel('Email').fill(account.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await page.getByRole('button', { name: 'Email me a code' }).click();
	await expect(page.getByRole('status')).toContainText('code');

	const { code } = await mailTo(account.email);
	await page.getByLabel('Digit 1 of 6').fill(code);

	await expect(page).toHaveURL(/\/app\/settings$/u);
	await expect(page.getByText(account.email)).toBeVisible();
	expect(await page.evaluate(() => localStorage.getItem('torsel.token'))).toMatch(/^ts_/u);
});

test('a sign-up on the phone keeps its password: the claim comes back with the code', async ({
	page,
	context
}) => {
	const account = { email: freshEmail(), password: 'phone-chosen-password' };

	await page.goto('/app/login');
	await page.getByLabel('Server address').fill(SERVER);
	await page.getByRole('button', { name: 'Connect' }).click();
	await page.getByLabel('Email').fill(account.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await passwordField(page).fill(account.password);
	await page.getByRole('button', { name: 'Create account' }).click();

	const { code } = await mailTo(account.email);
	await page.getByLabel('Digit 1 of 6').fill(code);
	await expect(page).toHaveURL(/\/app$/u);

	const login = await context.request.post(`${SERVER}/api/auth/login`, {
		...RETRY_RESET,
		data: { ...account, client: 'device', label: 'check' }
	});
	expect(login.status()).toBe(201);
});

test('an image reaches the phone with its device token, from a server on another origin', async ({
	page,
	context
}) => {
	const poster = readFileSync(join(import.meta.dirname, 'images/poster.jpg'));
	const still = readFileSync(join(import.meta.dirname, 'images/still.jpg'));
	const id = createHash('sha256').update(poster).digest('hex');
	await connectAndSignIn(page, newAccount());
	const headers = await deviceHeaders(page);

	const ws = new Workspace();
	const hlc = new Hlc('app-images');
	const records = new Map<string, Rec>();
	const commit = (changes: Change[]): void => {
		for (const change of changes) {
			const { rec } = ws.stamp(change, hlc.tick());
			records.set(rec.id, rec);
		}
	};
	const base = createBase(ws, 'Films');
	commit(base.changes);
	const table = createTable(
		ws,
		base.id,
		'Movies',
		[
			{ name: 'Title', type: 'text' },
			{ name: 'Poster', type: 'image' }
		],
		() => [{ name: names.en.views.grid, type: 'grid', config: {} }]
	);
	commit(table.changes);
	const ref = { id, type: 'image/jpeg', w: 342, h: 513, size: poster.length, name: 'dune.jpg' };
	commit(
		insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Dune', [table.fieldIds[1]]: [ref] }]).changes
	);

	const stored = await context.request.post(
		`${SERVER}/api/blobs/${base.id}/${id}?size=${poster.length}&offset=0`,
		{
			...RETRY_RESET,
			headers: { ...headers, 'content-type': 'application/octet-stream' },
			data: poster
		}
	);
	expect(stored.ok()).toBe(true);
	const synced = await context.request.post(`${SERVER}/api/sync`, {
		...RETRY_RESET,
		headers,
		data: { watermark: 0, push: [...records.values()] }
	});
	expect(synced.ok()).toBe(true);

	await page.goto('/app');
	await openTable(page, 'Movies');
	const line = page.locator('[data-row]').filter({ hasText: 'Dune' });
	const image = line.getByRole('img', { name: 'dune.jpg' });
	await expect(image).toBeVisible();
	await expect(image).toHaveAttribute('src', /^blob:/u);

	await line.getByRole('button').click();
	await page
		.getByRole('dialog')
		.locator('input[type="file"]:not([capture])')
		.setInputFiles({ name: 'still.jpg', mimeType: 'image/jpeg', buffer: still });
	await expect
		.poll(async () => {
			const response = await context.request.post(`${SERVER}/api/sync`, {
				...RETRY_RESET,
				headers,
				data: { watermark: 0, push: [] }
			});
			const { records: rows } = (await response.json()) as { records: Rec[] };
			const row = rows.find((record) => record.kind === 'row' && record.parent === table.id);
			const refs = (row?.data[table.fieldIds[1]] ?? []) as { id: string }[];
			const added = refs.find((item) => item.id !== id);
			if (added === undefined) return 0;
			const bytes = await context.request.get(`${SERVER}/api/blobs/${base.id}/${added.id}`, {
				...RETRY_RESET,
				headers
			});
			return bytes.status();
		})
		.toBe(200);
});

test.describe('on a phone in French', () => {
	test.use({ locale: 'fr-FR' });

	test('the static build opens in French', async ({ page }) => {
		await page.goto('/app');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
		await page.getByRole('button', { name: home.fr.newTable }).first().click();
		await nameTable(page, names.fr.table(1));
		await expect(page.getByRole('link', { name: shell.fr.allTables })).toBeVisible();
	});
});

test('the Android app counts a row added by kind, through its server', async ({
	page,
	context
}) => {
	const account = newAccount();
	await connectAndSignIn(page, account);
	const headers = await deviceHeaders(page);

	const ws = new Workspace();
	const hlc = new Hlc('app-counted');
	const records = new Map<string, Rec>();
	const commit = (changes: Change[]): void => {
		for (const change of changes) {
			const { rec } = ws.stamp(change, hlc.tick());
			records.set(rec.id, rec);
		}
	};
	const base = createBase(ws, 'Sorties');
	commit(base.changes);
	const table = createTable(ws, base.id, 'Depenses', [{ name: 'Motif', type: 'text' }], () => [
		{ name: names.en.views.entry, type: 'entry', config: {} }
	]);
	commit(table.changes);
	const synced = await context.request.post(`${SERVER}/api/sync`, {
		...RETRY_RESET,
		headers,
		data: { watermark: 0, push: [...records.values()] }
	});
	expect(synced.ok()).toBe(true);
	const session = await context.request.get(`${SERVER}/api/auth/session`, {
		...RETRY_RESET,
		headers
	});
	const { user } = (await session.json()) as { user: { id: string } };

	await page.goto('/app');
	await openTable(page, 'Depenses');
	const field = page.getByRole('combobox', { name: 'Motif' });
	await field.tap();
	await field.fill('Cinema');
	await page.getByRole('button', { name: 'Add', exact: true }).tap();

	const sent = async (): Promise<string> => {
		const response = await context.request.get(
			`${process.env.TORSEL_TEST_UMAMI}/__hits?account=${user.id}`
		);
		return ((await response.json()) as { body: string }[]).map(({ body }) => body).join('\n');
	};
	await expect.poll(sent).toContain('"name":"row_added"');
	const all = await sent();
	expect(all).toContain('"client":"app"');
	for (const private_ of ['Cinema', 'Motif', 'Depenses', 'depenses']) {
		expect(all).not.toContain(private_);
	}

	// Typed, not added, and the app closed: the next launch counts it, once.
	await field.fill('Theatre');
	await page.reload();
	await expect(field).toBeVisible();
	await field.tap();
	await page.getByRole('link', { name: 'All tables' }).tap();
	await expect
		.poll(() => replayed(context.request, user.id))
		.toEqual([
			'screen_opened settings',
			'screen_opened home',
			'screen_opened form',
			'row_added form',
			'form_left form',
			'screen_opened form',
			'screen_opened home'
		]);
});

test('a swipe Back from the edge drags the screen, then lands the one before in place', async ({
	page,
	context
}) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	// Android's side of the App plugin: its web stand-in can drop one of two listeners.
	await page.addInitScript(() => {
		const listeners: Record<string, (event: object) => void> = {};
		const tell = (event: object): void => listeners.edgeGesture?.(event);
		Object.assign(window, {
			Capacitor: {
				PluginHeaders: [
					{
						name: 'App',
						methods: [
							{ name: 'addListener' },
							{ name: 'removeListener' },
							{ name: 'minimizeApp', rtype: 'promise' }
						]
					}
				],
				nativeCallback: (
					_: string,
					method: string,
					{ eventName }: { eventName: string },
					listener: (event: object) => void
				) => {
					if (method === 'addListener') listeners[eventName] = listener;
					return eventName;
				},
				nativePromise: () => Promise.resolve()
			}
		});
		addEventListener('touchstart', () => tell({ phase: 'start', swipeEdge: 'left' }));
		addEventListener('touchmove', ({ touches }) =>
			tell({ phase: 'progress', progress: touches[0].clientX / innerWidth })
		);
		addEventListener('touchend', () => tell({ phase: 'commit' }));
	});
	await page.goto('/app');
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);
	await expect(page).toHaveURL(/\/app\/t\//u);
	const screen = page.locator('[data-screen]');

	const touch = await context.newCDPSession(page);
	const at = (x: number) => ({ touchPoints: [{ x, y: 400 }] });
	await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(2) });
	await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(200) });
	await expect(screen).toHaveAttribute('style', /translateX/u);
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

	await expect(page).toHaveURL(/\/app$/u);
	await expect(screen).not.toHaveAttribute('style', /transform/u);
	await expect(screen).toBeInViewport({ ratio: 1 });
});
