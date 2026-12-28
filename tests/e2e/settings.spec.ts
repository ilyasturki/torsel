import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext } from '@playwright/test';

import { createBase, createTable, defaultViews, insertRows } from '../../src/lib/core/actions.ts';
import {
	expect,
	mailedLink,
	newAccount,
	openSettings,
	passwordSignIn,
	pick,
	RETRY_RESET,
	seed,
	signIn,
	tablePath,
	test,
	untilReloaded,
	showRows,
	openAgents,
	editCell,
	cell,
	askPanel,
	openAsk
} from './harness.ts';

function seedRow(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Lifts', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
		return tablePath(table.id);
	});
}

test('holds the strict minimum, and says nothing about a sync that works', async ({
	page,
	account
}) => {
	await page.goto('/app/settings');

	await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
	await expect(page.getByText(account.email)).toBeVisible();
	// The rows in the order they are read. This server has no https address: only the tokens of
	// « Torsel in your apps » are offered.
	await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
		'Account',
		'Access tokens',
		'Services',
		'When the assistant opens a link',
		'Your data'
	]);
	await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Manage' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Download a copy' })).toBeVisible();

	await expect(page.getByLabel('Server address')).toHaveCount(0);
	await expect(page.getByPlaceholder('Ask, log, fix')).toBeHidden();
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect(page.getByRole('button', { name: /sync/iu })).toHaveCount(0);
});

test('without an account, offers to sign in, a copy of the data and erasing the device', async ({
	page
}) => {
	await page.goto('/app/settings');

	await expect(page.getByRole('heading', { name: 'This device’s settings' })).toBeVisible();
	await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
		'Account',
		'Your data',
		'This device'
	]);
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	const [file] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Download a copy' }).click()
	]);
	expect(file.suggestedFilename()).toMatch(/^torsel.*\.json$/u);

	await page.getByRole('button', { name: 'Erase for good' }).click();
	const asked = page.getByRole('dialog', { name: 'Erase this device?' });
	await expect(asked.getByRole('button', { name: 'Erase for good' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(asked).toHaveCount(0);
});

test('an app named in the chat opens its tab there, and Back returns to the chat', async ({
	page,
	account
}) => {
	void account;
	await page.route('**/api/auth/config', async (route) => {
		const answered = await route.fetch();
		await route.fulfill({ json: { ...(await answered.json()), reachable: true } });
	});
	await page.goto('/app');
	await openAsk(page);
	const panel = askPanel(page);
	const sheet = page.getByRole('dialog', { name: 'Torsel in your apps' });
	for (const name of ['ChatGPT', 'Gemini']) {
		await panel.getByRole('button', { name, exact: true }).click();
		await expect(sheet.getByRole('button', { name, exact: true })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await page.goBack();
		await expect(sheet).toHaveCount(0);
		await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
		await expect(page).toHaveURL(/\/app$/u);
	}
});

test('where AI apps can reach the server, each has a tab at a lasting address', async ({
	page,
	context,
	account,
	baseURL
}) => {
	void account;
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	// The e2e server is plain http on this machine, which it rightly calls unreachable.
	await page.route('**/api/auth/config', async (route) => {
		const answered = await route.fetch();
		await route.fulfill({ json: { ...(await answered.json()), reachable: true } });
	});
	const mcp = `${baseURL}/api/mcp`;
	await page.goto('/app/settings?app=chatgpt');

	const sheet = page.getByRole('dialog', { name: 'Torsel in your apps' });
	const tab = (name: string) => sheet.getByRole('button', { name, exact: true });
	await expect(tab('ChatGPT')).toHaveAttribute('aria-pressed', 'true');
	await expect(page).toHaveURL(/\/app\/settings$/u);
	await expect(sheet.getByText('From the ChatGPT website only, not from its app.')).toBeVisible();
	await sheet.getByRole('button', { name: 'Copy', exact: true }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(mcp);

	await tab('Gemini').click();
	await expect(
		sheet.getByText(/personal accounts in the United States, in English/u)
	).toBeVisible();

	await tab('Claude').click();
	const added = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Torsel&connectorUrl=${encodeURIComponent(mcp)}`;
	if (test.info().project.name === 'phone') {
		await sheet.getByRole('button', { name: 'Copy link' }).click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(added);
	} else {
		await expect(sheet.getByRole('link', { name: 'Open Claude' })).toHaveAttribute('href', added);
	}

	await tab('Other').click();
	await expect(sheet.getByRole('button', { name: 'Create token' })).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Torsel in your apps' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
	await expect(sheet).toHaveCount(0);
});

test('mints a read-only token that expires, and lists what it may do and when it was used', async ({
	page,
	account
}) => {
	void account;
	await page.goto('/app/settings');
	const agents = await openAgents(page);

	await expect(
		agents.locator('code', { hasText: /^claude mcp add --transport http torsel \S+\/api\/mcp$/u })
	).toBeVisible();

	await agents.getByRole('button', { name: 'Create token' }).click();
	await agents.getByRole('textbox', { name: 'Token name' }).fill('Reader');
	await pick(agents.getByRole('combobox', { name: 'Access' }), 'Read only');
	await pick(agents.getByRole('combobox', { name: 'Expiry' }), '30 days');
	await agents.getByRole('button', { name: 'Create token' }).click();

	const command = await agents.locator('code', { hasText: 'Authorization: Bearer' }).innerText();
	const token = /Bearer (ts_[\w-]+)/u.exec(command)?.[1];
	const details = agents.getByText(/^ts_[\w-]+…, read only/u);
	await expect(details).toHaveText(/^ts_[\w-]+…, read only, never used, expires \w+ \d+, \d{4}$/u);

	const listed = await page.request.post('/api/mcp', {
		headers: {
			authorization: `Bearer ${token}`,
			accept: 'application/json, text/event-stream'
		},
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
	});
	const tools = await listed.text();
	expect(tools).toContain('"list_bases"');
	expect(tools).not.toContain('"add_rows"');

	await page.reload();
	await openAgents(page);
	await expect(details).toHaveText(/, read only, last used \w+ \d+, \d{4}, expires /u);
});

test('AI asks before every link once told to, and a choice that fails is not shown as kept', async ({
	page,
	account,
	pageErrors
}) => {
	void account;
	const kept = async (): Promise<unknown> =>
		(await (await page.request.get('/api/auth/session')).json()).user.links;
	await page.goto('/app/settings');
	const links = page.getByRole('radiogroup', { name: 'When the assistant opens a link' });
	const inDoubt = links.getByRole('radio', { name: 'Ask when in doubt' });
	const always = links.getByRole('radio', { name: 'Always ask' });
	await expect(inDoubt).toBeChecked();

	await page.route('**/api/ai/links', (route) => route.abort());
	await always.click();
	await expect(page.getByRole('alert')).toHaveText('Couldn’t save this choice. Try again.');
	await expect(inDoubt).toBeChecked();
	expect(await kept()).toBe('auto');
	await page.unroute('**/api/ai/links');
	expect(pageErrors.splice(0)).toEqual(['console: Failed to load resource: net::ERR_FAILED']);

	await always.check();
	await expect.poll(kept).toBe('ask');
	await expect(page.getByRole('alert')).toHaveCount(0);
	await page.reload();
	await expect(always).toBeChecked();

	await inDoubt.check();
	await expect.poll(kept).toBe('auto');
});

test.describe('in French', () => {
	test.use({ locale: 'fr-FR' });

	test('a token says what it may do and when it expires in French', async ({ page, account }) => {
		void account;
		await page.goto('/app/settings');
		const agents = await openAgents(page);

		await agents.getByRole('button', { name: 'Créer un jeton' }).click();
		await pick(agents.getByRole('combobox', { name: 'Accès' }), 'Lecture seule');
		await pick(agents.getByRole('combobox', { name: 'Expiration' }), '90 jours');
		await agents.getByRole('button', { name: 'Créer un jeton' }).click();

		await expect(agents.getByText(/^ts_[\w-]+…, lecture seule/u)).toHaveText(
			/^ts_[\w-]+…, lecture seule, jamais utilisé, expire le \d+ \S+ \d{4}$/u
		);
	});
});

test('the header is silent when all is saved, and says what waits offline', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedRow(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();
	const header = page.getByRole('banner');
	await expect(header).not.toContainText(/Saved|Synced/u);
	await expect(header.getByRole('status')).toHaveCount(0);

	await context.setOffline(true);
	await editCell(page, 'Squat', 'Bench');
	const offline = page.getByRole('status').filter({ hasText: 'Offline' });
	await expect(offline).toHaveText('Offline, 1 to send');

	await context.setOffline(false);
	await expect(offline).toHaveCount(0);
});

test('an expired session asks to sign in again and shows no e-mail', async ({
	page,
	context,
	account
}) => {
	await page.goto(await seedRow(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	await context.clearCookies();
	await editCell(page, 'Squat', 'Bench');
	await expect(page.getByRole('status').filter({ hasText: 'Session expired' })).toContainText(
		'Session expired, 1 waiting edit stays here until you sign in again'
	);

	await page.getByRole('link', { name: 'sign in again' }).click();
	await expect(page).toHaveURL(/\/app\/login\?to=/u);
	await passwordSignIn(page, account);

	await expect(cell(page, 'Bench')).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect
		.poll(async () => {
			const response = await context.request.post('/api/sync', {
				...RETRY_RESET,
				data: { watermark: 0, push: [] }
			});
			return JSON.stringify(await response.json());
		})
		.toContain('Bench');
});

test('after a 401 the settings offer a sign-in link instead of the e-mail', async ({
	page,
	context,
	account
}) => {
	await page.goto('/app/settings');
	await expect(page.getByText(account.email)).toBeVisible();

	await context.clearCookies();
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

	await expect(page.getByRole('status')).toContainText('Session expired');
	await expect(page.getByText(account.email)).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
});

test('a failed sync offers a retry that clears it', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedRow(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	await page.route('**/api/sync', (route) =>
		route.fulfill({ status: 400, json: { message: 'raw server wording' } })
	);
	await editCell(page, 'Squat', 'Bench');
	const failed = page.getByRole('status').filter({ hasText: 'Sync failed' });
	await expect(failed).toHaveText(/Sync failed,\s+retry/u);

	await page.unroute('**/api/sync');
	await page.getByRole('button', { name: 'retry' }).click();
	await expect(failed).toHaveCount(0);
});

test('another account’s unsynced data can be erased', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedRow(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	await page.route('**/api/sync', (route) => route.fulfill({ status: 400, json: {} }));
	await editCell(page, 'Squat', 'Bench');
	await expect(page.getByRole('status').filter({ hasText: 'Sync failed' })).toBeVisible();

	await context.clearCookies();
	await signIn(context, newAccount());
	await page.unroute('**/api/sync');
	await page.reload();

	await expect(page.getByRole('status')).toContainText('another account’s data');
	await page.getByRole('button', { name: 'erase it' }).click();
	const confirm = page.getByRole('dialog', { name: 'Erase the other account’s data?' });
	await expect(confirm).toContainText('1 change never sent will be lost.');
	// Exporting would hand the other account’s rows to whoever is signed in.
	await expect(confirm.getByRole('button', { name: 'Export' })).toHaveCount(0);
	await untilReloaded(page, () => confirm.getByRole('button', { name: 'Erase for good' }).click());
	await expect(page.getByRole('status')).toHaveCount(0);
	await page.goto('/app');
	await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
	await expect(page.getByText('Lifts')).toHaveCount(0);
});

test('token errors are shown, and a token can be minted and revoked', async ({ page, account }) => {
	void account;
	await page.goto('/app/settings');
	await openAgents(page);

	await page.route('**/api/auth/tokens', (route) =>
		route.request().method() === 'POST'
			? route.fulfill({ status: 400, json: { message: 'raw server wording' } })
			: route.fallback()
	);
	await page.getByRole('button', { name: 'Create token' }).click();
	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.getByRole('alert')).toHaveText('Couldn’t create the token. Try again.');
	await page.unroute('**/api/auth/tokens');

	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.getByText('Copy it now.')).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Revoke' })).toBeVisible();

	await page.route('**/api/auth/tokens/*', (route) => route.fulfill({ status: 400, json: {} }));
	await page.getByRole('button', { name: 'Revoke' }).click();
	await expect(page.getByRole('alert')).toHaveText('Couldn’t revoke the token. Try again.');
	await page.unroute('**/api/auth/tokens/*');

	await page.getByRole('button', { name: 'Revoke' }).click();
	await expect(page.getByRole('button', { name: 'Revoke' })).toHaveCount(0);
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('signing out and erasing name what was never sent', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedRow(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	await page.route('**/api/sync', (route) => route.fulfill({ status: 400, json: {} }));
	await editCell(page, 'Squat', 'Bench');
	await page.goto('/app/settings');

	await page.getByRole('button', { name: 'Sign out' }).click();
	const leaving = page.getByRole('dialog', { name: 'Sign out?' });
	await expect(leaving).toContainText('1 change not sent yet stays on this device.');
	await expect(leaving.getByRole('button', { name: 'Export' })).toBeVisible();
	await leaving.getByRole('button', { name: 'Sign out' }).click();

	await page.getByRole('button', { name: 'Erase for good' }).click();
	const erasing = page.getByRole('dialog', { name: 'Erase this device?' });
	await expect(erasing).toContainText('1 change never sent will be lost.');
	await page.keyboard.press('Escape');
	await expect(erasing).toHaveCount(0);
});

test('opens with the network gone, warns before leaving unsent changes, and fills in after', async ({
	page,
	context,
	account,
	pageErrors
}) => {
	await seedRow(context.request);
	await page.goto('/app');
	await page.getByRole('link', { name: 'Lifts' }).click();
	await showRows(page);
	await expect(cell(page, 'Squat')).toBeVisible();
	await page.goto('/app');
	await page.waitForLoadState('networkidle');
	await context.setOffline(true);
	// The requests that find no network are logged by the browser.
	page.removeAllListeners('console');

	await page.getByRole('link', { name: 'Lifts' }).click();
	await showRows(page);
	await editCell(page, 'Squat', 'Front squat');
	if (test.info().project.name === 'phone') await page.goBack();
	await page.goBack();
	await openSettings(page);
	await expect(page.getByText(account.email)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Download a copy' })).toBeVisible();
	// What needs the server says so where its action was.
	const main = page.getByRole('main');
	await expect(main.getByText('Offline', { exact: true })).toHaveCount(3);
	await expect(page.getByRole('button', { name: 'Manage' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Sign out' }).click();
	const asked = page.getByRole('dialog', { name: 'Sign out?' });
	await expect(asked).toContainText('1 change');
	await page.keyboard.press('Escape');

	await context.setOffline(false);
	await expect(page.getByText('Offline', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Manage' })).toBeVisible();
	expect(pageErrors).toEqual([]);
});

test('a sign-in link whose answer is lost signs that browser in on the next try', async ({
	page,
	context,
	browser
}) => {
	const account = newAccount();
	await page.request.post('/api/auth/login-link', {
		data: { email: account.email, client: 'web' }
	});
	const link = await mailedLink(account.email);
	// The server takes the link and its answer never arrives.
	await page.route(
		'**/api/auth/verify-link',
		async (route) => {
			await route.fetch();
			await context.clearCookies();
			await route.abort('internetdisconnected');
		},
		{ times: 1 }
	);
	page.removeAllListeners('console');

	await page.goto(link);
	await expect(page.getByText('Offline', { exact: true })).toBeVisible();

	const other = await browser.newContext();
	const stranger = await other.newPage();
	await stranger.goto(link);
	await expect(stranger.getByText('This link has expired or was already used.')).toBeVisible();
	await other.close();

	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await page.waitForURL('**/app');
});

test('a sign-in link opened with the network gone is not called expired', async ({ page }) => {
	await page.route('**/api/auth/**', (route) => route.abort('internetdisconnected'));
	page.removeAllListeners('console');
	await page.goto('/app/login/link?token=abc');
	await expect(page.getByText('Offline', { exact: true })).toBeVisible();
});
