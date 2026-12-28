import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';

import { createBase, createTable, insertRows } from '../../src/lib/core/actions.ts';
import { DELETED, type Rec } from '../../src/lib/core/model.ts';
import {
	cell,
	codeSignIn,
	expect,
	menuItem,
	nameTable,
	newAccount,
	newRowButton,
	newRowFields,
	seed,
	signIn,
	tableMenu,
	test,
	untilReloaded
} from './harness.ts';

test.use({ examples: true });

const TABLES = 8;

const main = (page: Page) => page.getByRole('main');

const listed = (page: Page) => main(page).getByRole('list', { name: 'Tables' }).getByRole('link');

const space = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });

const remove = (page: Page) => page.getByRole('button', { name: 'Remove these examples' });

async function opened(page: Page): Promise<void> {
	await page.goto('/app');
	await expect(listed(page)).toHaveCount(TABLES);
}

async function onServer(request: APIRequestContext): Promise<Rec[]> {
	const answer = await request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await answer.json()) as { records: Rec[] };
	// A deleted space keeps its tables, but for those moved to another.
	const gone = new Set(records.filter((rec) => rec.data[DELETED]).map((rec) => rec.id));
	const tables = new Map(records.filter((rec) => rec.kind === 'table').map((rec) => [rec.id, rec]));
	const spaceOf = (rec: Rec) =>
		(tables.get(rec.kind === 'table' ? rec.id : rec.parent)?.data.space as string) ?? rec.base;
	return records.filter((rec) => !gone.has(rec.id) && !gone.has(spaceOf(rec)));
}

/** The names of the account's spaces, and of its tables. */
async function held(request: APIRequestContext) {
	const records = await onServer(request);
	const named = (kind: Rec['kind']) =>
		records
			.filter((rec) => rec.kind === kind)
			.map((rec) => rec.data.name as string)
			.sort();
	return { spaces: named('base'), tables: named('table') };
}

async function tablesOf(request: APIRequestContext) {
	return (await held(request)).tables;
}

async function signInByForm(page: Page, account: { email: string }) {
	await page.goto('/app/login');
	await codeSignIn(page, account);
	await page.waitForURL(/\/app$/u);
}

async function otherDevice(context: BrowserContext): Promise<Page> {
	const device = await context.browser()!.newContext(test.info().project.use);
	return device.newPage();
}

async function erase(page: Page): Promise<void> {
	await page.goto('/app/settings');
	await page.getByRole('button', { name: 'Erase for good' }).click();
	await untilReloaded(page, () =>
		page.getByRole('dialog').getByRole('button', { name: 'Erase for good' }).click()
	);
}

async function addRoom(page: Page, name: string): Promise<void> {
	await listed(page).filter({ hasText: 'Rooms' }).click();
	await newRowButton(page).click();
	const fields = newRowFields(page);
	await fields.getByLabel('Name', { exact: true }).fill(name);
	// The photo column has an « Add » of its own, above the sheet's.
	await fields.getByRole('button', { name: 'Add', exact: true }).last().click();
	await expect(cell(page, name)).toBeVisible();
	await page.goto('/app');
}

test('a device without an account opens on the examples, beside a space of its own', async ({
	page,
	baseURL
}) => {
	const outside: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		// The app's own audience count is not the examples'.
		const ours = url.startsWith(baseURL!) || url.startsWith('https://analytics.');
		if (url.startsWith('http') && !ours) outside.push(url);
	});

	await opened(page);
	await expect(space(page, 'Discover')).toHaveAttribute('aria-selected', 'true');

	await listed(page).filter({ hasText: 'Rooms' }).click();
	await expect(cell(page, 'Living room')).toBeVisible();
	await expect(main(page).locator('img').first()).not.toHaveJSProperty('naturalWidth', 0);

	await page.goto('/app');
	await space(page, 'My tables').click();
	await expect(listed(page)).toHaveCount(0);
	await expect(remove(page)).toHaveCount(0);
	expect(outside).toEqual([]);
});

test.describe('in French', () => {
	test.use({ locale: 'fr-FR' });

	test('the examples are in French', async ({ page }) => {
		await opened(page);
		await expect(space(page, 'Découvrir')).toHaveAttribute('aria-selected', 'true');
		await expect(space(page, 'Mes tables')).toBeVisible();
		await listed(page).filter({ hasText: 'Pièces' }).click();
		await expect(cell(page, 'Salon')).toBeVisible();
		await page.goto('/app');
		await expect(page.getByRole('button', { name: 'Retirer ces exemples' })).toBeVisible();
	});
});

test('the landing page’s try button leads to the examples', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: /^Try /u }).first().click();
	await expect(listed(page)).toHaveCount(TABLES);
});

test('the examples are removed at once, can be taken back, and stay removed', async ({ page }) => {
	await opened(page);
	await remove(page).click();
	await expect(space(page, 'Discover')).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(listed(page)).toHaveCount(TABLES);

	await remove(page).click();
	await expect(space(page, 'Discover')).toHaveCount(0);
	await page.reload();
	await expect(main(page).getByRole('button', { name: 'New table' })).toBeVisible();
	await expect(listed(page)).toHaveCount(0);

	// Erasing the device brings nothing back either.
	await erase(page);
	await page.goto('/app');
	await expect(main(page).getByText('No tables yet', { exact: false })).toBeVisible();
});

test('a table started among the examples lands in a space of one’s own', async ({ page }) => {
	await opened(page);
	await expect(main(page).getByRole('button', { name: 'Import a file' })).toHaveCount(0);
	await main(page).getByRole('button', { name: 'New table' }).click();
	await nameTable(page);
	await page.goto('/app');
	await expect(space(page, 'My tables')).toHaveAttribute('aria-selected', 'true');
	await expect(listed(page)).toHaveCount(1);
	await expect(main(page).getByRole('button', { name: 'Import a file' })).toBeVisible();

	// From the search too, and into the same space.
	await space(page, 'Discover').click();
	await expect(listed(page)).toHaveCount(TABLES);
	await page.keyboard.press('Control+p');
	await page.getByRole('option', { name: 'New table' }).click();
	await nameTable(page, 'Table 2');
	await page.goto('/app');
	await expect(listed(page)).toHaveCount(2);

	await space(page, 'Discover').click();
	await expect(listed(page)).toHaveCount(TABLES);
	await remove(page).click();
	await expect(listed(page)).toHaveCount(2);
	await page.reload();
	await expect(listed(page)).toHaveCount(2);
});

test('with no space of one’s own left, starting a table makes one', async ({ page }) => {
	await opened(page);
	await space(page, 'My tables').dispatchEvent('contextmenu');
	await menuItem(page, 'Delete').click();
	await expect(space(page, 'My tables')).toHaveCount(0);
	await main(page).getByRole('button', { name: 'New table' }).click();
	await nameTable(page);
	await page.goto('/app');
	await expect(space(page, 'Tables')).toHaveAttribute('aria-selected', 'true');
	await expect(listed(page)).toHaveCount(1);
	await space(page, 'Discover').click();
	await expect(listed(page)).toHaveCount(TABLES);
});

test('once removed from an account, they come back on none of its devices', async ({
	page,
	context
}) => {
	const account = newAccount(undefined, true);
	await signIn(context, account);
	await opened(page);
	await expect.poll(async () => (await tablesOf(context.request)).length).toBe(TABLES);
	await remove(page).click();
	await expect.poll(() => tablesOf(context.request)).toEqual([]);

	const phone = await otherDevice(context);
	await opened(phone);
	await signInByForm(phone, account);
	await expect(main(phone).getByText('No tables yet', { exact: false })).toBeVisible();
	await phone.reload();
	await expect(main(phone).getByText('No tables yet', { exact: false })).toBeVisible();
	expect(await tablesOf(context.request)).toEqual([]);
	await phone.context().close();
});

test('a device where they were removed gives none to the account made on it', async ({ page }) => {
	await opened(page);
	await remove(page).click();
	await erase(page);
	await signInByForm(page, newAccount(undefined, true));

	await expect(main(page).getByText('No tables yet', { exact: false })).toBeVisible();
	expect(await tablesOf(page.request)).toEqual([]);
});

test('removed before signing up, they stay removed once the device is erased', async ({ page }) => {
	await opened(page);
	await remove(page).click();
	await signInByForm(page, newAccount(undefined, true));
	await page.goto('/app/settings');
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await erase(page);

	await page.goto('/app');
	await expect(main(page).getByText('No tables yet', { exact: false })).toBeVisible();
});

test('one account removing them does not keep them from the next made on the device', async ({
	page
}) => {
	await signInByForm(page, newAccount(undefined, true));
	await expect.poll(async () => (await tablesOf(page.request)).length).toBe(TABLES);
	await remove(page).click();
	await expect(listed(page)).toHaveCount(0);
	await expect.poll(async () => (await tablesOf(page.request)).length).toBe(0);
	await page.goto('/app/settings');
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await erase(page);

	await signInByForm(page, newAccount(undefined, true));
	await expect(listed(page)).toHaveCount(TABLES);
});

test('a new account gets the examples once, with their photos', async ({ page, context }) => {
	const account = newAccount(undefined, true);
	await signIn(context, account);
	await opened(page);

	await expect.poll(async () => (await tablesOf(context.request)).length).toBe(TABLES);
	expect((await held(context.request)).spaces).toEqual(['Discover', 'My tables']);
	const rows = (await onServer(context.request)).filter((rec) => rec.kind === 'row');
	// An image cell is the one list of objects with an id.
	const photo = rows
		.flatMap((rec) => Object.values(rec.data))
		.flatMap((value) => (Array.isArray(value) ? (value as { id?: string }[]) : []))
		.find(({ id }) => id !== undefined)!;
	await expect
		.poll(async () => (await context.request.get(`/api/blobs/b_discover/${photo.id}`)).status())
		.toBe(200);

	const phone = await otherDevice(context);
	await signInByForm(phone, account);
	await expect(listed(phone)).toHaveCount(TABLES);
	expect(await tablesOf(context.request)).toHaveLength(TABLES);
	await phone.context().close();
});

test('a new account on a device that held another gets the examples', async ({ page }) => {
	const account = newAccount(undefined, true);
	const signOutThenInAs = async (next: { email: string }) => {
		await page.goto('/app/settings');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await page.getByRole('link', { name: 'Sign in', exact: true }).click();
		await codeSignIn(page, next);
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	};
	const first = newAccount();
	await signInByForm(page, first);
	await seed(page.request, (ws, commit) => {
		const base = createBase(ws, 'Mine');
		commit(base.changes);
		commit(createTable(ws, base.id, 'Lifts', [{ name: 'Name', type: 'text' }], () => []).changes);
	});
	await page.goto('/app');
	await expect(listed(page)).toHaveText([/Lifts/u]);

	await signOutThenInAs(account);
	await page.goto('/app');
	await expect(listed(page)).toHaveCount(TABLES);
	await expect(listed(page).filter({ hasText: 'Lifts' })).toHaveCount(0);
	await expect.poll(async () => (await tablesOf(page.request)).length).toBe(TABLES);

	await signOutThenInAs(first);
	await page.goto('/app');
	await expect(listed(page)).toHaveText([/Lifts/u]);
	expect(await tablesOf(page.request)).toEqual(['Lifts']);

	await signOutThenInAs(account);
	await page.goto('/app');
	await expect(listed(page)).toHaveCount(TABLES);
	expect(await tablesOf(page.request)).toHaveLength(TABLES);
});

test('what was changed before signing up is in the new account', async ({ page, context }) => {
	await opened(page);
	await addRoom(page, 'Cellar');
	await signInByForm(page, newAccount(undefined, true));

	await expect.poll(async () => (await tablesOf(page.request)).length).toBe(TABLES);
	const rows = (await onServer(page.request)).filter((rec) => rec.kind === 'row');
	expect(rows.some((rec) => Object.values(rec.data).includes('Cellar'))).toBe(true);
	await expect(listed(page)).toHaveCount(TABLES);
	await context.close();
});

test('an account that already existed gets none of them', async ({ page }) => {
	const account = newAccount();
	await opened(page);
	await signInByForm(page, account);

	await expect(main(page).getByText('No tables yet', { exact: false })).toBeVisible();
	await page.reload();
	await expect(main(page).getByText('No tables yet', { exact: false })).toBeVisible();
	expect(await held(page.request)).toEqual({ spaces: [], tables: [] });
});

test('an account that already existed gets the examples that were changed, and those alone', async ({
	page
}) => {
	const account = newAccount();
	await opened(page);
	await addRoom(page, 'Cellar');
	await signInByForm(page, account);

	await expect.poll(() => tablesOf(page.request)).toEqual(['Rooms']);
	await expect(listed(page)).toHaveCount(1);
});

test('a changed example moved to one’s own space outlives the others’ removal', async ({
	page
}) => {
	const account = newAccount();
	await opened(page);
	await addRoom(page, 'Cellar');
	await listed(page).filter({ hasText: 'Rooms' }).click();
	await tableMenu(page, 'Move to…');
	await page.getByRole('dialog').getByRole('button', { name: 'My tables' }).click();
	await page.goto('/app');
	await space(page, 'Discover').click();
	await remove(page).click();
	await expect(space(page, 'Discover')).toHaveCount(0);
	await signInByForm(page, account);

	await expect.poll(() => held(page.request)).toEqual({ spaces: ['My tables'], tables: ['Rooms'] });
	await page.reload();
	await expect(listed(page)).toHaveCount(1);
	await listed(page).filter({ hasText: 'Rooms' }).click();
	await expect(cell(page, 'Cellar')).toBeVisible();
});

test('without the lock plain http lacks, a new account still syncs', async ({ page, context }) => {
	await context.addInitScript(() =>
		Object.defineProperty(Navigator.prototype, 'locks', { value: undefined })
	);
	await page.goto('/app');
	await signInByForm(page, newAccount(undefined, true));
	await main(page).getByRole('button', { name: 'New table' }).click();
	await nameTable(page);
	await expect.poll(() => tablesOf(page.request)).toHaveLength(1);
});

for (const [space, rooms, kept] of [
	['Discover', 'Rooms', 'Rooms (2)'],
	['Découvrir', 'Pièces', 'Rooms']
]) {
	test(`a changed example joins the « ${space} » an account already has`, async ({
		page,
		context
	}) => {
		const account = newAccount();
		const elsewhere = await otherDevice(context);
		await signIn(elsewhere.context(), account);
		await seed(elsewhere.context().request, (ws, commit) => {
			const base = createBase(ws, space);
			commit(base.changes);
			const made = createTable(ws, base.id, rooms, [{ name: 'Name', type: 'text' }], () => []);
			commit(made.changes);
			commit(insertRows(ws, made.id, [{ [made.fieldIds[0]]: 'Theirs' }]).changes);
		});
		const before = await onServer(elsewhere.context().request);

		await opened(page);
		await addRoom(page, 'Cellar');
		await signInByForm(page, account);

		await expect.poll(() => tablesOf(page.request)).toEqual([rooms, kept].sort());
		await expect.poll(async () => (await held(page.request)).spaces).toEqual([space]);
		const after = await onServer(page.request);
		for (const theirs of before) expect(after.find(({ id }) => id === theirs.id)).toEqual(theirs);
		expect(after.some((rec) => Object.values(rec.data).includes('Cellar'))).toBe(true);
		const photo = after
			.flatMap((rec) => Object.values(rec.data))
			.flatMap((value) => (Array.isArray(value) ? (value as { id?: string }[]) : []))
			.find((image) => image?.id !== undefined)!;
		await expect
			.poll(async () => (await page.request.get(`/api/blobs/b_discover/${photo.id}`)).status())
			.toBe(200);

		await page.reload();
		await expect(listed(page)).toHaveCount(2);
		await listed(page).filter({ hasText: kept }).click();
		await expect(cell(page, 'Cellar')).toBeVisible();
		await expect(main(page).locator('img').first()).not.toHaveJSProperty('naturalWidth', 0);
		await elsewhere.context().close();
	});
}

test('only a new and empty account is said to be new', async ({ context }) => {
	const isNew = async () => {
		const answer = await context.request.post('/api/sync', {
			data: { watermark: 0, push: [], first: true }
		});
		return ((await answer.json()) as { newAccount?: true }).newAccount === true;
	};
	await signIn(context, newAccount());
	expect(await isNew()).toBe(false);
	await signIn(context, newAccount(undefined, true));
	expect(await isNew()).toBe(true);
	const base = { id: 'b_home', kind: 'base', base: 'b_home', parent: '' };
	const push = [{ ...base, data: { name: 'Mine' }, clocks: { name: '000000001.0000.spec' } }];
	await context.request.post('/api/sync', { data: { watermark: 0, push } });
	expect(await isNew()).toBe(false);
});

test.describe('with no network', () => {
	test.use({ serviceWorkers: 'allow' });

	test('a device opens on the examples and their photos', async ({ page, context }) => {
		// Only the app's code is kept on the device first: the examples are made with no network.
		await page.goto('/');
		await page.evaluate(() => localStorage.setItem('torsel.examples', 'removed'));
		await page.goto('/app');
		await page.evaluate(() => navigator.serviceWorker.ready);
		await context.setOffline(true);
		await page.evaluate(() => localStorage.removeItem('torsel.examples'));
		await opened(page);
		await listed(page).filter({ hasText: 'Rooms' }).click();
		await expect(cell(page, 'Living room')).toBeVisible();
		await expect(main(page).locator('img').first()).not.toHaveJSProperty('naturalWidth', 0);
	});
});
