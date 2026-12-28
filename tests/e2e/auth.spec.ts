import names from '../../src/lib/i18n/names.ts';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { APIRequestContext, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	askCode,
	cell,
	codeBox,
	codeSignIn,
	editCell,
	expect,
	expireEmailTokens,
	freePort,
	freshEmail,
	mailTo,
	nameTable,
	newAccount,
	newAddress,
	newRowButton,
	newRowFields,
	openAsk,
	RETRY_RESET,
	ROOT,
	seed,
	serveBuild,
	signIn,
	tablePath,
	test,
	untilReloaded,
	watchErrors,
	newRowButton,
	nameTable,
	cell,
	editCell,
	newRowFields,
	SETTINGS_TITLE
} from './harness.ts';
import type { Account } from './harness.ts';

const GOOGLE = process.env.TORSEL_TEST_GOOGLE ?? '';

/** The account's row as stored, whatever the app says of it. */
function stored(
	{ email }: Account,
	database: string = test.info().project.metadata.database
): { password_hash: string | null } | undefined {
	const db = new DatabaseSync(database, { timeout: 30_000 });
	const row = db.prepare('select password_hash from users where email = ?').get(email);
	db.close();
	return row as { password_hash: string | null } | undefined;
}

/** Posts from an address of its own unless told one, so only the limit under test fills up. */
const post = (
	request: APIRequestContext,
	path: string,
	data: Record<string, unknown>,
	from: string = newAddress()
) => request.post(path, { ...RETRY_RESET, data, headers: { 'x-forwarded-for': from } });

async function makeTable(page: Page, name = 'Table 1'): Promise<void> {
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page, name);
}

function seedLifts(page: Page) {
	return seed(page.context().request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Lifts', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
		return table.id;
	});
}

async function serverRecords(page: Page): Promise<string> {
	const response = await page.context().request.post('/api/sync', {
		...RETRY_RESET,
		data: { watermark: 0, push: [] }
	});
	return JSON.stringify(await response.json());
}

function googleProfile(profile: Record<string, unknown>): string {
	return Buffer.from(JSON.stringify(profile)).toString('base64url');
}

async function playGoogle(page: Page, profile: Record<string, unknown>): Promise<void> {
	await page
		.context()
		.addCookies([{ name: 'profile', value: googleProfile(profile), url: GOOGLE }]);
}

test.describe('no account', () => {
	test('the app opens at once and keeps its data, with nothing to sign in to first', async ({
		page
	}) => {
		await page.goto('/app/settings');
		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByRole('heading', { name: SETTINGS_TITLE })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);

		await page.goto('/app');
		await makeTable(page);
		await page.waitForTimeout(100);
		await page.reload();

		await expect(page.getByRole('heading', { name: 'Table 1' })).toBeVisible();
		await expect(page.getByRole('status')).toHaveCount(0);
	});

	test('one console stays clean: no account is not a 401', async ({ page }) => {
		const answers: number[] = [];
		page.on('response', (response) => {
			if (response.url().endsWith('/api/auth/session')) {
				answers.push(response.status());
			}
		});

		await page.goto('/app');
		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect.poll(() => answers).toEqual([200]);
	});

	test('the session check does not hold the app back', async ({ page }) => {
		await page.route('**/api/auth/session', () => {
			// never answered
		});

		await page.goto('/app');
		await makeTable(page);
	});

	test('an erase cut short by leaving the page finishes at the next start', async ({ page }) => {
		await page.goto('/app');
		await makeTable(page);
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Erase for good' }).click();
		// Another transaction over every store: the erase waits behind it until the page is gone.
		await page.evaluate(
			() =>
				new Promise<void>((held) => {
					const opening = indexedDB.open('torsel');
					opening.onsuccess = () => {
						const stores = [...opening.result.objectStoreNames];
						const store = opening.result.transaction(stores, 'readwrite').objectStore(stores[0]);
						const hold = () => {
							store.count().onsuccess = hold;
						};
						hold();
						held();
					};
				})
		);
		await page
			.getByRole('dialog', { name: 'Erase this device?' })
			.getByRole('button', { name: 'Erase for good' })
			.click();
		await page.goto('/app');

		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect(page.getByRole('link', { name: 'Table 1' })).toHaveCount(0);
	});

	test('the erase leaves a browser as new', async ({ page }) => {
		await page.goto('/app');
		await makeTable(page);
		await page.goto('/app/settings');

		await page.getByRole('button', { name: 'Erase for good' }).click();
		await untilReloaded(page, () =>
			page
				.getByRole('dialog', { name: 'Erase this device?' })
				.getByRole('button', { name: 'Erase for good' })
				.click()
		);

		await page.goto('/app');
		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect(page.getByRole('link', { name: 'Table 1' })).toHaveCount(0);
	});
});

test.describe('the sheet', () => {
	test('a new address gets an account from the code, where it was going, and comes back the same way', async ({
		page
	}) => {
		const account = { email: freshEmail() };
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await codeSignIn(page, account);

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(account.email)).toBeVisible();

		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, account);
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	});

	test('a new address gets an account from the link, where it was going', async ({ page }) => {
		const email = freshEmail();
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await askCode(page, email);

		const { link } = await mailTo(email);
		await page.goto(link ?? '');

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(email)).toBeVisible();
	});

	test('an account with a password, or an address never confirmed, comes in with the code and finds its tables', async ({
		page
	}) => {
		const account = newAccount();
		await signIn(page.context(), account);
		await seedLifts(page);
		await page.context().clearCookies();
		const db = new DatabaseSync(test.info().project.metadata.database, { timeout: 30_000 });
		db.prepare('update users set password_hash = ?, email_verified_at = null where email = ?').run(
			'kept-as-it-was',
			account.email
		);
		db.close();

		await page.goto('/app/login');
		await expect(page.locator('input[type="password"]')).toHaveCount(0);
		await codeSignIn(page, account);

		await expect(page.getByRole('link', { name: 'Lifts' }).first()).toBeVisible();
		expect(stored(account)?.password_hash).toBe('kept-as-it-was');
	});

	test('the address is one field that password managers and keyboards know', async ({ page }) => {
		await page.goto('/app/login');

		await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'email');
		await expect(page.getByLabel('Email')).toHaveAttribute('name', 'email');
		await expect(page.getByLabel('Email')).toHaveAttribute('type', 'email');
	});

	test('the code goes by itself at the sixth digit, and back keeps the address', async ({
		page
	}) => {
		const account = newAccount();
		await page.goto('/app');
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await askCode(page, account.email);

		await page.getByRole('button', { name: 'Back', exact: true }).click();
		await expect(page.getByLabel('Email')).toHaveValue(account.email);
		await expect(page.getByLabel('Email')).toBeFocused();

		const code = await askCode(page, account.email);
		await codeBox(page).pressSequentially(code);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
		await page.goto('/app/settings');
		await expect(page.getByText(account.email)).toBeVisible();
	});

	test('a wrong code is said in plain words, a pasted one spreads and goes', async ({ page }) => {
		const account = newAccount();
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		const code = await askCode(page, account.email);

		await codeBox(page).fill(code === '000000' ? '000001' : '000000');
		await expect(page.getByRole('alert')).toHaveText('That code is wrong or has expired.');
		await expect(codeBox(page)).toHaveValue('');

		await codeBox(page).focus();
		await page.evaluate(
			(text) => {
				const data = new DataTransfer();
				data.setData('text', text);
				document
					.querySelector('input[name="code"]')
					?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
			},
			`${code.slice(0, 3)} ${code.slice(3)}`
		);

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(account.email)).toBeVisible();
	});

	test('closing it leaves the app without an account', async ({ page }) => {
		await page.goto('/app');
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

		await expect(page.getByRole('dialog')).toHaveCount(0);
		await makeTable(page);
		await expect(page.getByRole('heading', { name: 'Table 1' })).toBeVisible();
	});

	test('the assistant sends to the same sheet, and is open again once signed in', async ({
		page
	}) => {
		await page.goto('/app');
		await openAsk(page);
		await expect(page.getByText('The assistant works with an account.')).toBeVisible();

		await page.locator('aside[aria-label="Ask"]').getByRole('link', { name: 'Sign in' }).click();
		await codeSignIn(page, newAccount());

		await expect(page.locator('aside[aria-label="Ask"]').getByRole('textbox')).toBeVisible();
	});

	test('by link, back to where it was going', async ({ page }) => {
		const account = newAccount();
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await askCode(page, account.email);

		const { link } = await mailTo(account.email);
		expect(new URL(link ?? '').origin).toBe(new URL(page.url()).origin);
		await page.goto(link ?? '');

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(account.email)).toBeVisible();
	});

	test('by link, in a browser that held another account', async ({ page }) => {
		const [before, account] = [newAccount(), newAccount()];
		await signIn(page.context(), before);
		await seedLifts(page);
		await page.goto('/app');
		await expect(page.getByText('Lifts').first()).toBeVisible();

		await page.context().request.post('/api/auth/login-link', {
			...RETRY_RESET,
			data: { email: account.email, client: 'web', to: '/app/settings' }
		});
		const { link } = await mailTo(account.email);
		await page.goto(link ?? '');
		await expect(page.getByText(`${before.email} is signed in here`)).toBeVisible();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(account.email)).toBeVisible();
		await page.goto('/app');
		await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
		await expect(page.getByText('Lifts')).toHaveCount(0);
	});

	test('an expired link says so and leads back with its destination', async ({ page }) => {
		const account = newAccount();
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await askCode(page, account.email);
		const { link } = await mailTo(account.email);

		expireEmailTokens();
		await page.goto(link ?? '');

		await expect(page.getByRole('alert')).toHaveText('This link has expired or was already used.');
		await page.getByRole('link', { name: 'Back to sign in' }).click();
		await expect(page).toHaveURL(/\/app\/login\?to=%2Fapp%2Fsettings$/u);
		await expect(page.getByLabel('Email')).toBeVisible();
	});

	test('a used link reads as expired', async ({ page, browser, baseURL }) => {
		const account = newAccount();
		await page.goto('/app/login');
		await askCode(page, account.email);
		const { link } = await mailTo(account.email);
		await page.goto(link ?? '');
		await expect(page).toHaveURL(/\/app$/u);

		const again = await browser.newContext({ baseURL });
		const second = await again.newPage();
		await second.goto(link ?? '');
		await expect(second.getByRole('alert')).toContainText('expired or was already used');
		await again.close();
	});

	test('a fourth mail in an hour is refused in a sentence', async ({ page }) => {
		const account = newAccount();
		await page.goto('/app/login');
		await askCode(page, account.email);

		for (let sent = 0; sent < 2; sent += 1) {
			await page.context().request.post('/api/auth/login-link', {
				...RETRY_RESET,
				data: { email: account.email }
			});
		}
		await page.getByRole('button', { name: 'Send the code again' }).click();

		await expect(page.getByRole('alert')).toHaveText(
			'Too many tries. Wait a moment and try again.'
		);
	});

	test('a signed-in visitor is bounced off the page, through the gate', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await expect(page).toHaveURL(/\/app\/settings$/u);

		await page.goto(`/app/login?to=${encodeURIComponent('/\\evil.com')}`);
		await expect(page).toHaveURL(/\/app$/u);

		await page.goto(`/app/login?to=${encodeURIComponent('https://evil.com/app')}`);
		await expect(page).toHaveURL(/\/app$/u);
	});

	test('an off-site destination is dropped on the way out too', async ({ page }) => {
		await page.goto(`/app/login?to=${encodeURIComponent('/\\evil.com')}`);
		await codeSignIn(page, newAccount());
		await expect(page).toHaveURL(/\/app$/u);
	});

	test('the consent line links the terms and the privacy policy', async ({ page }) => {
		await page.goto('/app/login');
		await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', '/terms');
		await expect(page.getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
			'href',
			'/privacy'
		);
	});
});

test.describe('what the server refuses', () => {
	test.beforeEach(() => {
		test.skip(
			test.info().project.name === 'phone' || process.env.TORSEL_TEST_DEV === '1',
			'the server, not the screen'
		);
	});

	const askMail = (request: APIRequestContext, email: string, from?: string) =>
		post(request, '/api/auth/login-link', { email, client: 'web' }, from);
	const tryCode = (request: APIRequestContext, email: string, code: string, from?: string) =>
		post(request, '/api/auth/verify-code', { email, code, client: 'web' }, from);
	const wrongFor = (code: string): string => (code === '000000' ? '000001' : '000000');

	test('a code serves once', async ({ request }) => {
		const account = newAccount();
		await askMail(request, account.email);
		const { code } = await mailTo(account.email);

		expect((await tryCode(request, account.email, code)).status()).toBe(200);
		expect((await tryCode(request, account.email, code)).status()).toBe(401);
	});

	test('a code expires', async ({ request }) => {
		const account = newAccount();
		await askMail(request, account.email);
		const { code } = await mailTo(account.email);
		const db = new DatabaseSync(test.info().project.metadata.database, { timeout: 30_000 });
		db.prepare(
			'update email_tokens set expires_at = 0 where user_id in (select id from users where email = ?)'
		).run(account.email);
		db.close();

		expect((await tryCode(request, account.email, code)).status()).toBe(401);
	});

	test('five wrong tries spend the code', async ({ request }) => {
		const account = newAccount();
		await askMail(request, account.email);
		const { code } = await mailTo(account.email);
		for (let tried = 0; tried < 5; tried += 1) {
			expect((await tryCode(request, account.email, wrongFor(code))).status()).toBe(401);
		}

		expect((await tryCode(request, account.email, code)).status()).toBe(401);
	});

	test('an address that no mail can reach is refused, not answered as sent', async ({
		request
	}) => {
		const answer = await askMail(request, 'sam@gmail');

		expect(answer.status()).toBe(400);
		expect(await answer.json()).toMatchObject({ message: 'email is not a valid address' });
	});

	test('an administrator signs out a lost device, and the account stays', async ({ request }) => {
		const account = newAccount();
		await askMail(request, account.email);
		const { code } = await mailTo(account.email);
		const signedIn = await post(request, '/api/auth/verify-code', {
			email: account.email,
			code,
			client: 'device',
			label: 'Phone'
		});
		const { token } = await signedIn.json();
		const listed = () =>
			request.get('/api/auth/tokens', {
				...RETRY_RESET,
				headers: { authorization: `Bearer ${token}` }
			});
		expect((await listed()).status()).toBe(200);

		const revoked = spawnSync('node', ['scripts/account.ts', 'revoke', account.email], {
			cwd: ROOT,
			env: { ...process.env, DATABASE_PATH: test.info().project.metadata.database }
		});

		expect(revoked.status).toBe(0);
		expect((await listed()).status()).toBe(401);
		expect(stored(account)).toBeDefined();
	});

	test('mails are capped per address, with or without an account', async ({ request }) => {
		for (const email of [newAccount().email, freshEmail()]) {
			for (let sent = 0; sent < 3; sent += 1) {
				expect(await (await askMail(request, email)).json()).toEqual({ status: 'ok' });
			}
			expect((await askMail(request, email)).status()).toBe(429);
		}
	});

	test('mails are capped per IP address', async ({ request }) => {
		const from = newAddress();
		for (let sent = 0; sent < 10; sent += 1) {
			expect((await askMail(request, freshEmail(), from)).status()).toBe(200);
		}

		expect((await askMail(request, freshEmail(), from)).status()).toBe(429);
	});

	test('tries are capped per address and per IP address', async ({ request }) => {
		const email = freshEmail();
		const from = newAddress();
		for (let tried = 0; tried < 30; tried += 1) {
			expect((await tryCode(request, email, '000000')).status()).toBe(401);
			expect((await tryCode(request, freshEmail(), '000000', from)).status()).toBe(401);
		}

		expect((await tryCode(request, email, '000000')).status()).toBe(429);
		expect((await tryCode(request, freshEmail(), '000000', from)).status()).toBe(429);
	});

	test('no password is taken or set anywhere', async ({ context, account }) => {
		for (const path of ['/api/auth/login', '/api/auth/signup', '/api/auth/password']) {
			const answer = await post(context.request, path, {
				email: account.email,
				password: 'whatever'
			});
			expect(answer.status(), path).toBe(404);
		}
	});

	test('the app installed before this change still signs in', async ({ request }) => {
		const account = newAccount();
		const known = await post(request, '/api/auth/lookup', { email: account.email });
		const unknown = await post(request, '/api/auth/lookup', { email: freshEmail() });
		expect(await known.json()).toEqual(await unknown.json());
		expect(await known.json()).toMatchObject({ exists: true, verified: true, hasPassword: false });

		await post(request, '/api/auth/login-link', { email: account.email, client: 'device' });
		const { code, link } = await mailTo(account.email);
		expect(link).toBeNull();
		const signedIn = await post(request, '/api/auth/verify-code', {
			email: account.email,
			code,
			client: 'device',
			label: 'Phone'
		});

		expect(signedIn.status()).toBe(201);
		expect(await signedIn.json()).toMatchObject({ token: expect.stringMatching(/^ts_/u) });
	});

	test('a server closed to new accounts says so first, answers every address alike and creates nothing', async ({
		browser
	}) => {
		const port = await freePort();
		const origin = `http://127.0.0.1:${port}`;
		const database = test.info().outputPath('closed.sqlite3');
		const log = test.info().outputPath('closed.log');
		const server = await serveBuild(
			'build/server',
			port,
			{ DATABASE_PATH: database, ORIGIN: origin, TORSEL_PUBLIC_SIGNUP: '' },
			log
		);
		const context = await browser.newContext({ baseURL: origin });
		try {
			const account = newAccount(database);
			const stranger = { email: freshEmail() };
			const page = await context.newPage();
			await page.goto('/app/login');
			await expect(page.getByText('This server doesn’t take new accounts.')).toBeVisible();

			const unknown = await askMail(context.request, stranger.email);
			const known = await askMail(context.request, account.email);
			expect(unknown.status()).toBe(known.status());
			expect(await unknown.json()).toEqual(await known.json());
			await expect.poll(() => readFileSync(log, 'utf8')).toContain(`to ${account.email} `);
			expect(readFileSync(log, 'utf8')).not.toContain(stranger.email);
			expect(stored(stranger, database)).toBeUndefined();

			await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
			await expect(page).toHaveURL(`${origin}/app`);
		} finally {
			await context.close();
			server.kill();
		}
	});
});

test.describe('local data at sign-in', () => {
	test('a first sign-in merges local data with the account’s, both ways', async ({ page }) => {
		const account = newAccount();
		await signIn(page.context(), account);
		await seedLifts(page);
		await page.context().clearCookies();

		await page.goto('/app');
		await makeTable(page, 'Table 1');
		await page.goto('/app/login');
		await codeSignIn(page, account);

		await page
			.getByRole('main')
			.getByRole('link', { name: /^(Table 1|Lifts)/u })
			.click();
		await page.waitForURL(/\/app\/t\//u);
		// The search lists every table but the one on screen.
		const here = await page.getByRole('banner').getByRole('heading').getAttribute('aria-label');
		const other = here === 'Lifts' ? 'Table 1' : 'Lifts';
		await page.getByRole('banner').getByRole('button', { name: 'Search', exact: true }).click();
		await page.getByRole('combobox', { name: 'Search' }).fill(other);
		await expect(
			page.getByRole('listbox', { name: 'Search' }).getByRole('option').filter({ hasText: other })
		).toBeVisible();
		await expect.poll(() => serverRecords(page)).toContain('Table 1');
		await expect(page.getByRole('status')).toHaveCount(0);

		// Signing out and back in sends the same tables again.
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, account);
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		for (const name of ['Table 1', 'Lifts']) {
			await expect
				.poll(async () => (await serverRecords(page)).split(`"name":"${name}"`).length - 1)
				.toBe(1);
		}
	});

	test('another account’s synced data gives way to the new account’s', async ({ page }) => {
		const first = newAccount();
		await signIn(page.context(), first);
		await seedLifts(page);
		await page.goto('/app');
		await expect(page.getByRole('link', { name: 'Lifts' }).first()).toBeVisible();

		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();

		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, newAccount());

		await expect(page.getByRole('link', { name: 'Lifts' })).toHaveCount(0);
		await expect(page.getByRole('status')).toHaveCount(0);
	});

	test('another account’s waiting edits are never pushed into this one', async ({ page }) => {
		const first = newAccount();
		await signIn(page.context(), first);
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();

		await page.goto('/app');
		await makeTable(page, 'Table 1');
		await page.goto('/app/login');
		await codeSignIn(page, newAccount());

		await expect(page.getByRole('status')).toContainText('another account’s data');
		await page.waitForTimeout(1600);
		expect(await serverRecords(page)).not.toContain('Table 1');
	});

	test('another account is shown none of the unsent tables, which go out when theirs returns', async ({
		page
	}) => {
		const first = newAccount();
		await signIn(page.context(), first);
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();
		await page.goto('/app');
		await makeTable(page, 'Table 1');
		const table = new URL(page.url()).pathname;
		await page.goto('/app/login');
		await codeSignIn(page, newAccount());
		await expect(page.getByRole('status')).toContainText('another account’s data');

		await page.addInitScript(() => {
			new MutationObserver(() => {
				if (document.body?.textContent?.includes('Table 1')) sessionStorage.setItem('drawn', '1');
			}).observe(document, { subtree: true, childList: true, characterData: true });
		});
		for (const path of ['/app', table, '/app/settings']) {
			await page.goto(path);
			await expect(page.getByRole('status')).toContainText('another account’s data');
			await expect(page.getByText('Table 1')).toHaveCount(0);
			await expect(page).toHaveTitle('Torsel');
		}
		expect(await page.evaluate(() => sessionStorage.getItem('drawn'))).toBeNull();
		await page.getByRole('button', { name: 'erase it' }).click();
		const confirm = page.getByRole('dialog', { name: 'Erase the other account’s data?' });
		await expect(confirm.getByRole('button', { name: 'Erase for good' })).toBeVisible();
		await expect(confirm.getByRole('button', { name: 'Export' })).toHaveCount(0);
		await page.keyboard.press('Escape');

		// Home lists the tables, were the screen drawn again on the way out.
		await page.goto('/app');
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.waitForURL('**/app/login');
		expect(await page.evaluate(() => sessionStorage.getItem('drawn'))).toBeNull();
		await codeSignIn(page, first);
		await expect.poll(() => serverRecords(page)).toContain('Table 1');
	});

	test('offline, another account left signed in gets no tables, only the way back to them', async ({
		page,
		pageErrors
	}) => {
		const first = newAccount();
		await signIn(page.context(), first);
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();
		await page.goto('/app');
		await makeTable(page, 'Table 1');
		// The owner, signed out, keeps them with no server to ask.
		await page.route('**/api/**', (route) => route.abort());
		await page.reload();
		await expect(page.getByRole('heading', { name: 'Table 1' })).toBeVisible();
		await page.unroute('**/api/**');
		await page.goto('/app/login');
		await codeSignIn(page, newAccount());
		await expect(page.getByRole('status')).toContainText('another account');

		await page.route('**/api/**', (route) => route.abort());
		await page.goto('/app');
		await expect(page.getByRole('status')).toContainText(
			'These tables belong to another account than the one signed in here.'
		);
		await expect(page.getByText('Nothing is lost. Go online, sign out')).toBeVisible();
		await expect(page.getByRole('button')).toHaveCount(0);
		await expect(page.getByText('Table 1')).toHaveCount(0);

		await page.unroute('**/api/**');
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.waitForURL('**/app/login');
		await codeSignIn(page, first);
		await expect.poll(() => serverRecords(page)).toContain('Table 1');
		await expect(page.getByRole('link', { name: 'Table 1' }).first()).toBeVisible();
		// The requests this test cut itself.
		pageErrors.splice(
			0,
			pageErrors.length,
			...pageErrors.filter((one) => !one.includes('ERR_FAILED'))
		);
	});

	test('a half-typed entry stays out of reach of another account, and waits for its own', async ({
		page
	}) => {
		const first = newAccount();
		await signIn(page.context(), first);
		const form = await seed(page.request, (ws, commit) => {
			const base = createBase(ws, 'Gym');
			commit(base.changes);
			const ledger = createTable(ws, base.id, 'Ledger', [{ name: 'Name', type: 'text' }], () =>
				defaultViews(names.en)
			);
			commit(ledger.changes);
			const entry = createView(ws, ledger.id, { name: 'Quick add', type: 'entry' });
			commit(entry.changes);
			return tablePath(ledger.id, entry.id);
		});
		await page.goto(form);
		await page.getByRole('combobox', { name: 'Name' }).fill('Half typed');
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		const asked = page.getByRole('dialog', { name: 'Sign out?' });
		await asked.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await expect(page.getByLabel('Email')).toBeVisible();
		await page.evaluate(() => {
			new MutationObserver(() => {
				if (/Ledger|Quick add/u.test(document.body.textContent ?? '')) {
					sessionStorage.setItem('drawn', '1');
				}
			}).observe(document, { subtree: true, childList: true, characterData: true });
		});
		await codeSignIn(page, newAccount());

		for (const path of [undefined, form, '/app']) {
			if (path !== undefined) await page.goto(path);
			await expect(page.getByRole('status')).toContainText('another account’s data');
			await expect(page.getByRole('textbox').or(page.getByRole('combobox'))).toHaveCount(0);
			await expect(newRowButton(page)).toHaveCount(0);
			await expect(page.getByText(/Ledger|Quick add/u)).toHaveCount(0);
		}
		expect(await page.evaluate(() => sessionStorage.getItem('drawn'))).toBeNull();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.waitForURL('**/app/login');
		await codeSignIn(page, first);
		await page.waitForURL('**/app');
		await page.goto(form);

		await expect(page.getByRole('combobox', { name: 'Name' })).toHaveValue('Half typed');
		expect(await serverRecords(page)).not.toContain('Half typed');
	});

	test('signing out stays in the app, keeps the data and asks nothing', async ({
		page,
		account
	}) => {
		void account;
		const table = await seedLifts(page);
		await page.goto(tablePath(table));
		await expect(cell(page, 'Squat')).toBeVisible();

		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Your data stays on this device')).toBeVisible();
		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByRole('status', { name: /session/iu })).toHaveCount(0);

		await page.reload();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toHaveCount(0);

		await page.goto(tablePath(table));
		await expect(cell(page, 'Squat')).toBeVisible();
		await expect(page.getByRole('status')).toHaveCount(0);
	});

	test('an expired session survives a reload and says the data is safe', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto('/app/settings');
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

		await context.clearCookies();
		await page.reload();

		await expect(page.getByRole('status')).toContainText(
			'Session expired, your data stays here, sign in again'
		);
	});

	test('signed out with a change never sent, the header does not say it is saved', async ({
		page,
		account
	}) => {
		void account;
		await page.goto(tablePath(await seedLifts(page)));
		await expect(cell(page, 'Squat')).toBeVisible();
		await page.route('**/api/sync', (route) => route.abort('internetdisconnected'));
		await editCell(page, 'Squat', 'Bench');
		await expect(cell(page, 'Bench')).toBeVisible();

		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await page
			.getByRole('dialog', { name: 'Sign out?' })
			.getByRole('button', { name: 'Sign out' })
			.click();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();

		const header = page.getByRole('banner');
		await expect(header.getByText('1 edit stays on this device')).toBeVisible();
		await page.reload();
		await expect(header.getByText('1 edit stays on this device')).toBeVisible();
	});

	test('other tabs follow a sign-out and a sign-in', async ({ page, context, account }) => {
		await page.goto('/app/settings');
		await expect(page.getByText(account.email)).toBeVisible();
		const other = await context.newPage();
		await other.goto('/app/settings');
		await expect(other.getByText(account.email)).toBeVisible();

		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(other.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		await expect(other.getByRole('status')).toHaveCount(0);

		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, account);
		await expect(other.getByText(account.email)).toBeVisible();
		await other.close();
	});

	test('a sign-out landing while another tab signs in holds', async ({
		page,
		context,
		account,
		pageErrors
	}) => {
		await page.goto('/app/settings');
		await expect(page.getByText(account.email)).toBeVisible();

		const other = await context.newPage();
		watchErrors(other, pageErrors);
		let release = (): void => undefined;
		const released = new Promise<void>((resolve) => {
			release = resolve;
		});
		await other.route('**/api/auth/session', async (route) => {
			const answered = await route.fetch();
			await released;
			await route.fulfill({ response: answered });
		});
		await other.goto('/app/settings');
		await expect(other.getByRole('heading', { name: SETTINGS_TITLE })).toBeVisible();

		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		const answered = other.waitForResponse('**/api/auth/session');
		release();
		await answered;

		await expect(other.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		await expect(other.getByText(account.email)).toHaveCount(0);
		await other.unroute('**/api/auth/session');
		await other.reload();
		await expect(other.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
		await expect(other.getByRole('status')).toHaveCount(0);
		await other.close();
	});
});

test.describe('Google', () => {
	test('a verified profile signs up and returns where it was going', async ({ page }) => {
		const email = freshEmail();
		await playGoogle(page, { sub: email, email, email_verified: true });

		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await page.getByRole('link', { name: 'Continue with Google' }).click();

		await expect(page).toHaveURL(/\/app\/settings$/u);
		await expect(page.getByText(email)).toBeVisible();
	});

	test('it joins an existing account, which the code still opens', async ({ page }) => {
		const account = newAccount();
		await playGoogle(page, { sub: account.email, email: account.email, email_verified: true });

		await page.goto('/app/login');
		await page.getByRole('link', { name: 'Continue with Google' }).click();
		await expect(page).toHaveURL(/\/app$/u);

		await page.goto('/app/settings');
		await expect(page.getByText(account.email)).toBeVisible();
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByText('Signed out')).toBeVisible();

		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, account);
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	});

	test('an unverified address is refused and the error does not survive a refresh', async ({
		page
	}) => {
		const email = freshEmail();
		await playGoogle(page, { sub: email, email, email_verified: false });

		await page.goto('/app/login?to=%2Fapp%2Fsettings');
		await page.getByRole('link', { name: 'Continue with Google' }).click();

		await expect(page.getByRole('alert')).toContainText('Google sign-in didn’t go through');
		await expect(page).toHaveURL(/\/app\/login\?to=%2Fapp%2Fsettings$/u);
		await page.reload();
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByRole('alert')).toHaveText('');
	});

	test('a forged state is refused', async ({ page }) => {
		await page.goto(`/api/auth/google?code=${googleProfile({ sub: 'x' })}&state=forged`);
		await expect(page.getByRole('alert')).toContainText('Google sign-in didn’t go through');
	});

	test('it stays hidden on a server with no client ID', async ({ page }) => {
		await page.route('**/api/auth/config', (route) =>
			route.fulfill({ json: { signUp: true, google: false, emailDelivers: true } })
		);
		await page.goto('/app/login');
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0);
	});
});

test.describe('headers', () => {
	test('a page carries the policy, and SQLite still runs under it', async ({ page }) => {
		const response = await page.goto('/app');
		const headers = response?.headers() ?? {};

		test.skip(process.env.TORSEL_TEST_DEV === '1', 'vite dev serves its own policy');
		expect(headers['content-security-policy']).toContain("'wasm-unsafe-eval'");
		expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['x-frame-options']).toBe('DENY');
		expect(headers['referrer-policy']).toBe('same-origin');
		expect(headers['permissions-policy']).toContain('camera=()');

		await makeTable(page);
		await newRowButton(page).click();
		await expect(newRowFields(page)).toBeVisible();
	});

	test('the api answers with them too, and is never cached', async ({ page }) => {
		const response = await page.context().request.get('/api/auth/config', RETRY_RESET);
		const headers = response.headers();

		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['cache-control']).toContain('no-store');
	});
});
