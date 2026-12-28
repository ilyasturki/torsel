import { readFileSync } from 'node:fs';
import { join as pathOf } from 'node:path';

import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

import {
	addField,
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	type FieldSpec
} from '../../src/lib/core/actions.ts';
import type { Value } from '../../src/lib/core/model.ts';
import names from '../../src/lib/i18n/names.ts';
import type { Account } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

const firstRow = (page: Page): Locator =>
	onPhone() ? page.locator('[data-row]').first() : page.getByRole('row').nth(1);

const rowOf = (page: Page, title: string): Locator =>
	onPhone()
		? page.locator('[data-row]').filter({ hasText: title })
		: page.getByRole('row').filter({ hasText: title });

/** A photo is added from its cell's own sheet at a desk, and from the row's on a phone. */
async function openPhoto(page: Page): Promise<Locator> {
	if (onPhone()) {
		await rowOf(page, 'Squat').getByRole('button').click();
		return page.getByRole('dialog', { name: 'Squat' });
	}
	await rowOf(page, 'Squat').locator('td[aria-colindex="3"]').click();
	await page.keyboard.press('Enter');
	return page.getByRole('dialog', { name: 'Photo' });
}
import {
	cell,
	closeSheets,
	columnMenu,
	editCell,
	expect,
	freshEmail,
	mailTo,
	mailedLink,
	menuItem,
	newAccount,
	passwordSignIn,
	pick,
	seed,
	signIn,
	tableList,
	tableMenu,
	tablePath,
	test,
	toastButton,
	watchErrors,
	showRows,
	openRowButtons,
	gridOnly,
	openColumnMenu
} from './harness.ts';

type Guest = { account: Account; context: BrowserContext; page: Page };

async function join(browser: Browser, errors: string[], locale = 'en-US'): Promise<Guest> {
	const account = newAccount();
	const { baseURL, viewport, hasTouch, isMobile } = test.info().project.use;
	const context = await browser.newContext({ baseURL, viewport, hasTouch, isMobile, locale });
	await signIn(context, account);
	const page = await context.newPage();
	watchErrors(page, errors);
	return { account, context, page };
}

function seedSets(context: BrowserContext, fields: { name: string; link?: boolean }[] = []) {
	return seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const other = createTable(ws, base.id, 'Coaches', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(other.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Kg', type: 'number' },
				...fields.map(({ name }) => ({ name, type: 'link' as const, target: other.id }))
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [exercise, kg] = table.fieldIds;
		commit(
			insertRows(ws, table.id, [
				{ [exercise]: 'Squat', [kg]: 100 },
				{ [exercise]: 'Bench press', [kg]: 80 }
			]).changes
		);
		return tablePath(table.id);
	});
}

const dialog = (page: Page, title = 'Share “Sets”') => page.getByRole('dialog', { name: title });

async function invite(page: Page, email: string, role: string): Promise<void> {
	await tableMenu(page, 'Share');
	await dialog(page).getByRole('textbox', { name: 'Email address' }).fill(email);
	await pick(dialog(page).getByRole('combobox', { name: 'Access' }), role);
	await dialog(page).getByRole('button', { name: 'Invite' }).click();
	await expect(dialog(page).getByRole('list', { name: 'Shared with' })).toContainText(email);
	await page.keyboard.press('Escape');
	await expect(dialog(page)).toHaveCount(0);
}

const waiting = (page: Page) => page.getByRole('list', { name: 'Invitations' });

/** Says yes on the home. */
async function accept(page: Page): Promise<void> {
	await page.goto('/app');
	await waiting(page).getByRole('button', { name: 'Accept' }).click();
	await expect(waiting(page)).toHaveCount(0);
}

const synced = (page: Page) =>
	page.waitForResponse((response) => response.url().endsWith('/api/sync') && response.ok());

/** What coming back to the app does. */
async function sync(page: Page): Promise<void> {
	const done = synced(page);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await done;
}

test('two accounts edit one table, and it leaves the guest once taken back', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	const first = synced(page);
	await page.goto(path);
	await first;
	const alone = page.waitForRequest('**/api/sync');
	await sync(page);
	expect(Object.keys((await alone).postDataJSON()).sort()).toEqual([
		'mark',
		'now',
		'owner',
		'push',
		'watermark'
	]);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can edit rows');

	await accept(guest.page);
	const owned = guest.page.getByRole('list', { name: `Shared by ${account.email}` });
	await expect(owned.getByRole('link')).toHaveCount(1);
	await owned.getByRole('link', { name: 'Sets' }).click();
	await showRows(guest.page);
	await editCell(guest.page, '100', '105');
	await sync(guest.page);
	await sync(page);
	await expect(cell(page, '105')).toBeVisible();
	await editCell(page, '80', '85');
	await sync(page);
	await sync(guest.page);
	await expect(cell(guest.page, '85')).toBeVisible();

	// A phone lists the newest first: sorting up would leave its top row where it was.
	const [order, sorted, unsorted] = onPhone()
		? ['Sort descending', 'Squat', 'Bench press']
		: ['Sort ascending', 'Bench press', 'Squat'];
	await columnMenu(guest.page, 'Kg', order);
	await expect(firstRow(guest.page)).toContainText(sorted);
	await sync(guest.page);
	await sync(page);
	await expect(firstRow(page)).toContainText(unsorted);
	await guest.page.reload();
	await expect(firstRow(guest.page)).toContainText(sorted);

	await guest.context.setOffline(true);
	await editCell(guest.page, 'Squat', 'Front squat');
	await tableMenu(page, 'Share');
	await dialog(page)
		.getByRole('button', { name: `Remove ${guest.account.email}` })
		.click();
	await expect(dialog(page).getByRole('list')).toHaveCount(0);
	await guest.context.setOffline(false);
	await expect(
		guest.page.getByRole('status').filter({
			hasText: '“Sets” is no longer shared with you. 1 change made here couldn’t be sent.'
		})
	).toBeVisible();
	await expect(guest.page.getByText('This table is no longer shared with you.')).toBeVisible();
	await guest.page.reload();
	await expect(guest.page.getByText('No tables', { exact: false }).first()).toBeVisible();
	await page.keyboard.press('Escape');
	await sync(page);
	await expect(cell(page, 'Squat')).toBeVisible();
	await guest.context.close();
});

test('a guest’s deleted row comes back from the owner’s Settings, with who deleted it', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.getByRole('link', { name: 'Sets' }).click();
	await showRows(guest.page);
	if (onPhone()) {
		await openRowButtons(guest.page).filter({ hasText: 'Squat' }).click();
	} else {
		await cell(guest.page, 'Squat').click();
		await guest.page.getByRole('button', { name: 'Open row' }).first().click();
	}
	const row = guest.page.getByRole('dialog', { name: 'Squat' });
	await row.getByRole('button', { name: 'More' }).click();
	const sent = synced(guest.page);
	await guest.page.getByRole('menuitem', { name: 'Delete row' }).click();
	await sent;

	await page.goto('/app/settings');
	const deleted = page.locator('section').filter({ hasText: 'Recently deleted' });
	await expect(deleted).toContainText(`Sets, deleted by ${guest.account.email}`);
	await deleted.getByRole('button', { name: 'Restore Squat' }).click();
	await expect(deleted).toHaveCount(0);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await guest.context.close();
});

test('a guest’s photo shows in the owner’s table', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Photo', type: 'image' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
		return tablePath(table.id);
	});
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');

	await accept(guest.page);
	await guest.page.goto(path);
	const sheet = await openPhoto(guest.page);
	await sheet.locator('input[type="file"]:not([capture])').setInputFiles({
		name: 'squat.jpg',
		mimeType: 'image/jpeg',
		buffer: readFileSync(pathOf(import.meta.dirname, 'images/still.jpg'))
	});
	await expect(sheet.getByRole('button', { name: 'squat.jpg', exact: true })).toBeVisible();
	await guest.page.keyboard.press('Escape');
	await sync(guest.page);

	const loaded = (at: Page) =>
		expect
			.poll(() =>
				rowOf(at, 'Squat')
					.getByRole('img')
					.evaluate((image: HTMLImageElement) => image.naturalWidth)
			)
			.toBeGreaterThan(0);
	await sync(page);
	await loaded(page);
	await guest.context.close();

	const again = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(again, guest.account);
	const fresh = await again.newPage();
	await fresh.goto(path);
	await loaded(fresh);
	await again.close();
});

test('a viewer reads and sorts, with nothing that would be refused', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can view');
	await seedSets(guest.context);

	await accept(guest.page);
	await expect(guest.page.getByRole('link', { name: 'Sets' })).toHaveCount(2);
	await expectListedByOwner(guest.page, account.email);
	await guest.page
		.getByRole('list', { name: `Shared by ${account.email}` })
		.getByRole('link', { name: 'Sets' })
		.click();
	await expect(cell(guest.page, 'Squat')).toBeVisible();
	await expect(guest.page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
	await expect(guest.page.getByRole('button', { name: 'Add field' })).toHaveCount(0);
	if (onPhone()) {
		await openRowButtons(guest.page).filter({ hasText: 'Squat' }).click();
		const row = guest.page.getByRole('dialog', { name: 'Squat' });
		await expect(row).toBeVisible();
		await expect(row.getByRole('textbox')).toHaveCount(0);
		await guest.page.keyboard.press('Escape');
		await expect(row).toHaveCount(0);
	} else {
		await cell(guest.page, 'Squat').dblclick();
		await expect(guest.page.getByRole('gridcell').getByRole('textbox')).toHaveCount(0);
	}
	await columnMenu(guest.page, 'Kg', 'Sort ascending');
	await expect(firstRow(guest.page)).toContainText('Bench press');
	await openColumnMenu(guest.page, 'Kg');
	await expect(menuItem(guest.page, 'Hide')).toBeVisible();
	for (const name of ['Rename', 'Edit field', 'Delete']) {
		await expect(menuItem(guest.page, name)).toHaveCount(0);
	}
	await guest.page.keyboard.press('Escape');
	await closeSheets(guest.page);
	await guest.page.getByRole('banner').getByRole('button', { name: 'More' }).click();
	const menu = onPhone() ? guest.page.getByRole('dialog') : guest.page.getByRole('menu');
	await expect(
		menu.getByRole(onPhone() ? 'button' : 'menuitem').filter({ hasText: /\S/u })
	).toHaveText(['Export as CSV', 'Leave table']);
	await guest.page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await guest.page.getByRole('banner').getByRole('button', { name: 'Search', exact: true }).click();
	await guest.page.getByRole('combobox', { name: 'Search' }).fill('squat');
	await guest.page.getByRole('option', { name: /Squat/u }).first().click();
	await expect(cell(guest.page, 'Squat')).toBeVisible();
	await guest.page.evaluate(() => {
		const data = new DataTransfer();
		data.items.add(new File(['Exercise,Kg\nDeadlift,140'], 'sets.csv', { type: 'text/csv' }));
		window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
	});
	await expect(
		guest.page.getByRole('dialog', { name: 'Import' }).getByRole('combobox', { name: 'Into' })
	).toHaveValue('A new table');
	await guest.context.close();
});

test('a viewer of a form opens the rows of its history', async ({
	account,
	context,
	browser,
	pageErrors
}) => {
	void account;
	const guest = await join(browser, pageErrors);
	const table = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const make = (name: string, fields: FieldSpec[], row: Value[]) => {
			const made = createTable(ws, base.id, name, fields, () => []);
			commit(made.changes);
			const data = Object.fromEntries(made.fieldIds.map((id, at) => [id, row[at]]));
			commit(insertRows(ws, made.id, [data]).changes);
			return made;
		};
		const items = make('Items', [{ name: 'Item', type: 'text' }], ['Milk']);
		const buys = make(
			'Buys',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Date', type: 'date' },
				{ name: 'Price', type: 'number' }
			],
			['Milk', '2026-01-05', 2]
		);
		const source = { field: buys.fieldIds[0], table: items.id, name: items.fieldIds[0] };
		commit(
			createView(ws, buys.id, { name: 'Shopping', type: 'entry', config: { source } }).changes
		);
		return buys.id;
	});
	const invited = await context.request.put(`/api/shares/${table}`, {
		data: { email: guest.account.email, role: 'viewer' }
	});
	expect(invited.ok()).toBe(true);
	await accept(guest.page);
	await guest.page.getByRole('link', { name: 'Buys' }).click();
	const past = guest.page.getByRole('group', { name: 'Last time' });
	await past.getByRole('button').filter({ hasText: 'Milk' }).click();
	await expect(guest.page.getByRole('dialog')).toContainText('Price');
	await guest.context.close();
});

async function expectListedByOwner(page: Page, owner: string): Promise<void> {
	for (const name of ['Tables', `Shared by ${owner}`]) {
		const list = page.getByRole('main').getByRole('list', { name, exact: true });
		await expect(list.getByRole('link', { name: 'Sets' })).toHaveCount(1);
	}
}

/** From a table, the header's search is the way to a table of another space. */
async function searchTable(page: Page, name: string): Promise<void> {
	await page.getByRole('banner').getByRole('button', { name: 'Search', exact: true }).click();
	await page.getByRole('combobox', { name: 'Search' }).fill(name);
	await page
		.getByRole('listbox', { name: 'Search' })
		.getByRole('option', { name: new RegExp(`^${name}`, 'u') })
		.first()
		.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
}

test('an invited address without an account finds the invitation once it signs up', async ({
	page,
	context,
	account,
	browser,
	pageErrors
}) => {
	const email = freshEmail();
	await page.goto(await seedSets(context));
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, email, 'Can edit rows');

	const { baseURL, viewport, hasTouch, isMobile } = test.info().project.use;
	const other = await browser.newContext({ baseURL, viewport, hasTouch, isMobile });
	const guest = await other.newPage();
	watchErrors(guest, pageErrors);
	await guest.goto(await mailedLink(email));
	await guest.getByLabel('Email').fill(email);
	await guest.getByRole('button', { name: 'Continue', exact: true }).click();
	await guest.getByRole('button', { name: 'Create account' }).click();
	await expect(guest.getByRole('heading', { name: 'Check your email' })).toBeVisible();
	await guest.getByLabel('Digit 1 of 6').fill((await mailTo(email)).code);

	await expect(guest.getByText(`${account.email} wants to share “⁨Sets⁩” with you`)).toBeVisible();
	await guest.getByRole('button', { name: 'Accept' }).click();
	await showRows(guest);
	await expect(cell(guest, 'Squat')).toBeVisible();
	await expect(guest).toHaveURL(/\/app\/t\/sets/u);
	await guest.goto('/app');
	await expect(guest.getByRole('list', { name: `Shared by ${account.email}` })).toBeVisible();
	await other.close();
});

test('a guest leaves a table, and what they wrote stays', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can edit rows');

	await accept(guest.page);
	await guest.page.goto(path);
	await editCell(guest.page, '100', '105');
	await tableMenu(guest.page, 'Leave table');
	const asked = dialog(guest.page, 'Leave “Sets”?');
	await asked.getByRole('button', { name: 'Leave table' }).click();
	await expect(guest.page).toHaveURL(/\/app$/u);
	await expect(guest.page.getByText('No tables', { exact: false }).first()).toBeVisible();
	await expect(guest.page.getByRole('status')).toHaveText('You left “Sets”.');

	await sync(page);
	await expect(cell(page, '105')).toBeVisible();
	await tableMenu(page, 'Share');
	await expect(dialog(page).getByRole('textbox', { name: 'Email address' })).toBeVisible();
	await expect(dialog(page).getByRole('list')).toHaveCount(0);
	await guest.context.close();
});

test('the owner changes a role and takes back a removal; a linked table says why it stays', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seedSets(context);
	await page.goto(path);
	await invite(page, 'someone@e2e.test', 'Can view');
	await tableMenu(page, 'Share');
	const role = dialog(page).getByRole('combobox', { name: 'What someone@e2e.test can do' });
	await expect(role).toHaveValue('Can view');
	await pick(role, 'Can edit rows');
	await expect(page.getByRole('status')).toContainText('someone@e2e.test: can edit rows');
	await dialog(page).getByRole('button', { name: 'Remove someone@e2e.test' }).click();
	await expect(role).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(role).toHaveValue('Can edit rows');

	const linked = await seedSets(context, [{ name: 'Coach', link: true }]);
	await page.goto(linked);
	await tableMenu(page, 'Share');
	await expect(dialog(page)).toContainText('“Coach” reads rows of another table');
	await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
});

/** Holds the device's syncs until `free` is called; `asked` says one is waiting. */
async function heldSync(page: Page): Promise<{ asked: Promise<void>; free: () => void }> {
	const asked = Promise.withResolvers<void>();
	const freed = Promise.withResolvers<void>();
	await page.route('**/api/sync', async (route) => {
		asked.resolve();
		await freed.promise;
		await route.continue();
	});
	return {
		asked: asked.promise,
		free: freed.resolve
	};
}

async function sharedWith(context: BrowserContext, path: string): Promise<string[]> {
	const answer = await context.request.get(`/api/shares/${path.split('/').at(-1)}`);
	if (answer.status() === 404) return [];
	const { people: listed } = (await answer.json()) as { people: { email: string; role: string }[] };
	return listed.map(({ email, role }) => `${email} ${role}`);
}

function seedSalaries(context: BrowserContext): Promise<string> {
	return seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Salaries', [{ name: 'Who', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Nobody else' }]).changes);
		return tablePath(table.id);
	});
}

test('an undo or an invitation still waiting stays with the table it began on', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seedSets(context);
	const other = await seedSalaries(context);
	await page.goto(other);
	await expect(cell(page, 'Nobody else')).toBeVisible();
	await searchTable(page, 'Sets');
	const toSalaries = async (): Promise<void> => {
		await page.keyboard.press('Escape');
		await expect(dialog(page)).toHaveCount(0);
		await page.goBack();
		await expect(cell(page, 'Nobody else')).toBeVisible();
	};
	await invite(page, 'kept@e2e.test', 'Can view');
	await tableMenu(page, 'Share');
	await dialog(page).getByRole('button', { name: 'Remove kept@e2e.test' }).click();
	await expect(dialog(page).getByRole('list')).toHaveCount(0);
	await toSalaries();
	const undone = page.waitForResponse((response) => response.request().method() === 'PUT');
	await toastButton(page, 'Undo').click();
	await undone;
	expect(await sharedWith(context, other)).toEqual([]);
	await expect(page.getByRole('status')).toContainText('kept@e2e.test: can view');
	expect(await sharedWith(context, path)).toEqual(['kept@e2e.test viewer']);

	await searchTable(page, 'Sets');
	await tableMenu(page, 'Share');
	await pick(
		dialog(page).getByRole('combobox', { name: 'What kept@e2e.test can do' }),
		'Can edit rows'
	);
	await expect(page.getByRole('status')).toContainText('kept@e2e.test: can edit rows');
	await toSalaries();
	await toastButton(page, 'Undo').click();
	await expect(page.getByRole('status')).toContainText('kept@e2e.test: can view');
	expect(await sharedWith(context, path)).toEqual(['kept@e2e.test viewer']);

	await searchTable(page, 'Sets');
	await tableMenu(page, 'Share');
	await dialog(page).getByRole('textbox', { name: 'Email address' }).fill('late@e2e.test');
	const held = await heldSync(page);
	await dialog(page).getByRole('button', { name: 'Invite' }).click();
	await held.asked;
	await page.keyboard.press('Escape');
	await searchTable(page, 'Salaries');
	await tableMenu(page, 'Share');
	const invited = page.waitForResponse((response) => response.request().method() === 'PUT');
	held.free();
	await invited;
	expect(await sharedWith(context, other)).toEqual([]);
	await expect(page.getByRole('status')).toContainText('late@e2e.test');
	await expect(dialog(page, 'Share “Salaries”').getByRole('list')).toHaveCount(0);
	expect(await sharedWith(context, path)).toHaveLength(2);
});

test('leaving a table while another opens leaves the one it was asked for', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	void page;
	const guest = await join(browser, pageErrors);
	const sets = await seedSets(context);
	const salaries = await seedSalaries(context);
	for (const path of [sets, salaries]) {
		const invited = await context.request.put(`/api/shares/${path.split('/').at(-1)}`, {
			data: { email: guest.account.email, role: 'editor' }
		});
		expect(invited.ok()).toBe(true);
	}
	await guest.page.goto('/app');
	const yes = waiting(guest.page).getByRole('button', { name: 'Accept' });
	for (const left of [1, 0]) {
		await yes.first().click();
		await expect(yes).toHaveCount(left);
	}
	await guest.page.getByRole('link', { name: 'Sets' }).click();
	await showRows(guest.page);
	await expect(cell(guest.page, 'Squat')).toBeVisible();
	await tableMenu(guest.page, 'Leave table');
	const held = await heldSync(guest.page);
	await dialog(guest.page, 'Leave “Sets”?').getByRole('button', { name: 'Leave table' }).click();
	await held.asked;
	await guest.page.keyboard.press('Escape');
	await searchTable(guest.page, 'Salaries');
	await showRows(guest.page);
	const left = guest.page.waitForResponse(
		(response) =>
			response.url().includes('/api/invitations/') && response.request().method() === 'DELETE'
	);
	held.free();
	await left;
	expect(await sharedWith(context, salaries)).toHaveLength(1);
	expect(await sharedWith(context, sets)).toEqual([]);
	await expect(guest.page.getByRole('status')).toHaveText('You left “Sets”.');
	await expect(cell(guest.page, 'Nobody else')).toBeVisible();

	await tableMenu(guest.page, 'Leave table');
	const again = await heldSync(guest.page);
	await dialog(guest.page, 'Leave “Salaries”?')
		.getByRole('button', { name: 'Leave table' })
		.click();
	await again.asked;
	await page.goto(salaries);
	await tableMenu(page, 'Rename');
	const name = page.getByRole('banner').getByRole('textbox', { name: 'Table name' });
	await name.fill('Wages');
	const renamed = synced(page);
	await name.press('Enter');
	await renamed;
	again.free();
	await expect(guest.page).toHaveURL(/\/app$/u);
	await guest.context.close();
});

test('a table is not left while the edits made in it are still waiting to be sent', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.goto(path);
	await expect(cell(guest.page, 'Squat')).toBeVisible();

	await guest.page.route('**/api/sync', (route) => route.abort('internetdisconnected'));
	await editCell(guest.page, '100', '105');
	await tableMenu(guest.page, 'Leave table');
	const leave = dialog(guest.page, 'Leave “Sets”?');
	await leave.getByRole('button', { name: 'Leave table' }).click();
	await expect(leave.getByRole('alert')).toBeVisible();
	expect(await sharedWith(context, path)).toHaveLength(1);

	await guest.page.unroute('**/api/sync');
	await leave.getByRole('button', { name: 'Leave table' }).click();
	await expect(guest.page).toHaveURL(/\/app$/u);
	expect(await sharedWith(context, path)).toEqual([]);
	await page.reload();
	await expect(cell(page, '105')).toBeVisible();
	await guest.context.close();
});

test('an edit the server refuses for good does not keep a guest in the table', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.goto(path);
	await expect(cell(guest.page, 'Squat')).toBeVisible();

	await guest.page.route('**/api/sync', async (route) => {
		const { push } = route.request().postDataJSON() as { push: unknown[] };
		if (push.length > 0) await route.fulfill({ status: 413 });
		else await route.continue();
	});
	await editCell(guest.page, '100', '105');
	await tableMenu(guest.page, 'Leave table');
	await dialog(guest.page, 'Leave “Sets”?').getByRole('button', { name: 'Leave table' }).click();
	await expect(guest.page).toHaveURL(/\/app$/u);
	await expect(
		guest.page.getByRole('status').filter({ hasText: '1 change made here couldn’t be sent.' })
	).toBeVisible();
	expect(await sharedWith(context, path)).toEqual([]);
	await guest.context.close();
});

test('a photo once refused keeps a guest in while it is still being tried', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Photo', type: 'image' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
		return tablePath(table.id);
	});
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.goto(path);

	let status = 413;
	const tried: number[] = [];
	await guest.page.route('**/api/blobs/**', async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		tried.push(status);
		await route.fulfill({ status });
	});
	const sheet = await openPhoto(guest.page);
	await sheet.locator('input[type="file"]:not([capture])').setInputFiles({
		name: 'squat.jpg',
		mimeType: 'image/jpeg',
		buffer: readFileSync(pathOf(import.meta.dirname, 'images/still.jpg'))
	});
	await expect(sheet.getByRole('button', { name: 'squat.jpg', exact: true })).toBeVisible();
	await guest.page.keyboard.press('Escape');
	await expect.poll(() => tried).toContain(413);

	status = 429;
	await guest.page.reload();
	await expect.poll(() => tried).toContain(429);
	await tableMenu(guest.page, 'Leave table');
	const leaving = dialog(guest.page, 'Leave “Sets”?');
	await leaving.getByRole('button', { name: 'Leave table' }).click();
	await expect(leaving.getByRole('alert')).toContainText('Not synced yet');
	expect(await sharedWith(context, path)).toHaveLength(1);
	await guest.context.close();
});

const people = (page: Page) => dialog(page).getByRole('list', { name: 'Shared with' });

test('an editor who loses the right to write, or a row, offline reads what was not kept', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.goto(path);
	await expect(cell(guest.page, 'Squat')).toBeVisible();

	await guest.context.setOffline(true);
	await editCell(guest.page, '100', '105');
	// A phone's line opens its sheet; a grid takes the cell, then its gutter.
	if (test.info().project.name === 'phone') {
		await openRowButtons(page).filter({ hasText: 'Squat' }).click();
	} else {
		await cell(page, 'Squat').click();
		await openRowButtons(page).first().click();
	}
	const row = page.getByRole('dialog', { name: 'Squat' });
	await row.getByRole('button', { name: 'More' }).click();
	const deleted = synced(page);
	await menuItem(page, 'Delete row').click();
	await deleted;
	await guest.context.setOffline(false);
	const said = guest.page.getByRole('status');
	await expect(
		said.filter({
			hasText: 'The row “Squat” was deleted in the meantime. Your change to it wasn’t kept.'
		})
	).toBeVisible();
	const clipped = await said
		.locator('span')
		.first()
		.evaluate(
			(text) => text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight
		);
	expect(clipped).toBe(false);
	await expect(cell(guest.page, 'Squat')).toHaveCount(0);
	// Past the time any passing notice gets.
	await guest.page.waitForTimeout(7000);
	await expect(said).toContainText('wasn’t kept');
	await said.getByRole('button', { name: 'Close' }).click();
	await expect(said).toHaveCount(0);

	await guest.context.setOffline(true);
	await editCell(guest.page, '80', '85');
	await editCell(guest.page, 'Bench press', 'Bench');
	await tableMenu(page, 'Share');
	const role = dialog(page).getByRole('combobox', {
		name: `What ${guest.account.email} can do`
	});
	await pick(role, 'Can view');
	await expect(page.getByRole('status')).toContainText('can view');
	await guest.context.setOffline(false);
	await expect(
		said.filter({ hasText: 'You can now only view “Sets”. 1 change made here couldn’t be sent.' })
	).toBeVisible();
	await expect(cell(guest.page, 'Bench press')).toBeVisible();
	await expect(cell(guest.page, '80')).toBeVisible();
	await expect(guest.page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
	await guest.context.close();
});

test('an invitation leaves though the device cannot sync, and says so when it cannot leave', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSets(context));
	await expect(cell(page, 'Squat')).toBeVisible();
	await page.route('**/api/sync', (route) => route.fulfill({ json: {} }));
	await invite(page, 'someone@e2e.test', 'Can view');

	await page.route('**/api/shares/**', (route) =>
		route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.fallback()
	);
	await tableMenu(page, 'Share');
	await dialog(page).getByRole('textbox', { name: 'Email address' }).fill('other@e2e.test');
	await dialog(page).getByRole('button', { name: 'Invite' }).click();
	await expect(dialog(page).getByRole('alert')).toBeVisible();
	await expect(dialog(page).getByRole('list')).not.toContainText('other@e2e.test');
});

test('someone already on the list keeps their role, and a waiting invitation goes again', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSets(context));
	const email = freshEmail();
	await invite(page, email, 'Can view');
	await tableMenu(page, 'Share');
	const asked = dialog(page);
	await asked.getByRole('textbox', { name: 'Email address' }).fill(email);
	await pick(asked.getByRole('combobox', { name: 'Access' }), 'Can edit rows');
	await asked.getByRole('button', { name: 'Invite' }).click();
	await expect(asked.getByRole('alert')).toHaveText('This person is already on the list.');
	const role = asked.getByRole('combobox', { name: `What ${email} can do` });
	await expect(role).toHaveValue('Can view');

	const first = await mailedLink(email);
	const again = page.waitForResponse(
		(response) => response.url().includes('/api/shares/') && response.request().method() === 'POST'
	);
	await asked.getByRole('button', { name: `Send the invitation to ${email} again` }).click();
	expect((await again).ok()).toBe(true);
	expect(await mailedLink(email)).toBe(first);
	// Nothing leaves this server by mail: the dialog must not say it did.
	await expect(asked.getByRole('alert')).toContainText('The email couldn’t be sent again.');
});

test('the owner sees which table others can open', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can view');
	const mark = page.getByRole('banner').getByText('shared with others');
	await sync(page);
	await expect(mark).toHaveCount(0);
	await accept(guest.page);
	await sync(page);
	await expect(mark).toHaveCount(1);
	await page.reload();
	await expect(mark).toHaveCount(1);
	const list = await tableList(page);
	await expect(list.getByRole('option', { name: 'Sets, shared with others' })).toHaveCount(1);
	await expect(list.getByRole('option', { name: 'Coaches', exact: true })).toHaveCount(1);
	await page.keyboard.press('Escape');

	await tableMenu(page, 'Share');
	await dialog(page)
		.getByRole('button', { name: `Remove ${guest.account.email}` })
		.click();
	await expect(people(page)).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(mark).toHaveCount(0);
	await guest.context.close();
});

test('an invitation opened with another address says so, and lets them switch', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedSets(context);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	const other = await join(browser, pageErrors);
	const guest = await join(browser, pageErrors);
	await invite(page, guest.account.email, 'Can view');
	const link = await mailedLink(guest.account.email);

	await other.page.goto(link);
	const said = other.page.getByText(`There’s no invitation for ${other.account.email} here.`);
	await expect(said).toBeVisible();
	await expect(other.page.locator('body')).not.toContainText(guest.account.email);
	await other.page.getByRole('button', { name: 'Use another address' }).click();
	await expect(
		other.page.getByText('To see the invitation, use the address that got its email.')
	).toBeVisible();
	await passwordSignIn(other.page, guest.account);
	await expect(
		other.page.getByText(`${account.email} wants to share “⁨Sets⁩” with you`)
	).toBeVisible();
	await other.context.close();
	await guest.context.close();
});

test('nothing of the table comes before the yes, and the owner sees the answer', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can edit rows');

	const answer = guest.page.waitForResponse('**/api/sync');
	await guest.page.goto('/app');
	expect(await (await answer).text()).not.toMatch(/Squat|Exercise/u);
	await expect(waiting(guest.page)).toContainText(
		`${account.email} wants to share “⁨Sets⁩” with you`
	);
	await expect(guest.page.getByRole('link', { name: 'Sets' })).toHaveCount(0);

	await tableMenu(page, 'Share');
	await expect(people(page)).toContainText('waiting');
	await page.keyboard.press('Escape');

	await waiting(guest.page).getByRole('button', { name: 'Decline' }).click();
	await expect(waiting(guest.page)).toHaveCount(0);
	await tableMenu(page, 'Share');
	await expect(people(page)).toContainText('declined');
	await expect(people(page).getByRole('combobox')).toHaveCount(0);
	await page.keyboard.press('Escape');

	await toastButton(guest.page, 'Undo').click();
	await expect(waiting(guest.page)).toHaveCount(1);
	await guest.page.goto(await mailedLink(guest.account.email));
	await guest.page.getByRole('button', { name: 'Accept' }).click();
	await showRows(guest.page);
	await expect(cell(guest.page, 'Squat')).toBeVisible();
	await guest.page.goBack();
	await guest.page.goto(await mailedLink(guest.account.email));
	await showRows(guest.page);
	await expect(cell(guest.page, 'Squat')).toBeVisible();
	await guest.context.close();
});

test('an invitation is answered in French', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	await page.goto(await seedSets(context));
	await expect(cell(page, 'Squat')).toBeVisible();
	const guest = await join(browser, pageErrors, 'fr-FR');
	await invite(page, guest.account.email, 'Can view');
	await guest.page.goto('/app');
	const line = guest.page.getByRole('list', { name: 'Invitations' });
	await expect(line).toContainText(`${account.email} veut partager`);
	await line.getByRole('button', { name: 'Refuser' }).click();
	await expect(line).toHaveCount(0);
	await guest.context.close();
});

test('a stranger’s formulas run out of time, and the guest’s app goes on', async ({
	context,
	browser,
	account,
	pageErrors
}) => {
	const table = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const fields = [
			{ name: 'Exercise', type: 'text' as const },
			{ name: 'Kg', type: 'number' as const }
		];
		const table = createTable(ws, base.id, 'Sets', fields, () => defaultViews(names.en));
		commit(table.changes);
		const [exercise, kg] = table.fieldIds;
		const long = "printf('%.*c', 190000, 'a')";
		const formulas = {
			Double: `{{${kg}}} * 2 /* a note */`,
			Endless:
				'(with recursive c(n) as (select 1 union all select n + 1 from c) select count(*) from c)',
			Backtrack: "REGEXMATCH(REPT('a', 40) || 'b', '^(a+)+$')",
			Cased: `REGEXMATCH({{${exercise}}}, '(?i:SQUAT)')`,
			Like: `${long} like '%' || printf('%.*c', 90000, 'a') || 'b%'`,
			Criterion: `(select COUNTIF(${long}, '*' || printf('%.*c', 90000, 'a') || 'b'))`,
			Escape: `1) as x from ${table.id}; pragma query_only = on; select (1`
		};
		for (const [name, expr] of Object.entries(formulas)) {
			commit(addField(ws, table.id, { name, type: 'formula', expr, result: 'number' }).changes);
		}
		commit(insertRows(ws, table.id, [{ [exercise]: 'Squat', [kg]: 100 }]).changes);
		return table.id;
	});
	const guest = await join(browser, pageErrors);
	const own = await seedSets(guest.context);
	// By the API: on their owner's own page, formulas that never end run without end.
	const invited = await context.request.put(`/api/shares/${table}`, {
		data: { email: guest.account.email, role: 'viewer' }
	});
	expect(invited.ok(), 'inviting through the API').toBe(true);

	await accept(guest.page);
	const reader = guest.page;
	await reader.evaluate(() => {
		const seen = window as unknown as { gap: number };
		let last = performance.now();
		seen.gap = 0;
		setInterval(() => {
			seen.gap = Math.max(seen.gap, performance.now() - last);
			last = performance.now();
		}, 20);
	});
	await reader
		.getByRole('list', { name: `Shared by ${account.email}` })
		.getByRole('link')
		.click();
	await expect(cell(reader, '200')).toBeVisible();
	const problems = reader.getByRole('alert');
	await expect(problems).toContainText("Endless can't be calculated: the formula takes too long");
	await expect(problems).toContainText("Backtrack can't be calculated: the formula takes too long");
	await expect(problems).toContainText("Escape can't be calculated: a formula is one expression");
	await expect(problems).toContainText(
		"Cased can't be calculated: its text pattern doesn't run in a shared table"
	);
	await expect(problems).toContainText("Like can't be calculated");
	await expect(problems).toContainText("Criterion can't be calculated");
	await expect(problems).not.toContainText('Double');
	const gap = await reader.evaluate(() => (window as unknown as { gap: number }).gap);
	expect(gap, 'the longest the page held still').toBeLessThan(5_000);

	await reader.goto(own);
	await editCell(reader, '100', '105');
	await expect(cell(reader, '105')).toBeVisible();
	await expect(reader.getByRole('alert')).toHaveCount(0);

	await reader.goto(tablePath(table));
	await tableMenu(reader, 'Leave table');
	await dialog(reader, 'Leave “Sets”?').getByRole('button', { name: 'Leave table' }).click();
	await expect(reader).toHaveURL(/\/app$/u);
	await expect(reader.getByRole('list', { name: `Shared by ${account.email}` })).toHaveCount(0);
	await guest.context.close();
});

test('a text an editor made slow stops its column, never its owner’s app', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	gridOnly();
	test.slow();
	const fragile = '^([a-z0-9]+\\.?)+@';
	const planted = `${'a'.repeat(120)}!`;
	const today = new Date().toISOString().slice(0, 10);
	const { sets, mails } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Note', type: 'text' },
				{ name: 'Search', type: 'text' },
				{ name: 'Day', type: 'date' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [note, search, day] = table.fieldIds;
		const fragileOn = `REGEXMATCH({{${note}}}, '${fragile}')`;
		const add = (name: string, expr: string, result: 'number' | null = 'number'): string => {
			const field = addField(ws, table.id, { name, type: 'formula', expr, result });
			commit(field.changes);
			return field.id;
		};
		add('Length', `length({{${note}}})`);
		const mail = add('Is mail', fragileOn);
		add('Found', `REGEXMATCH({{${note}}}, {{${search}}})`);
		add('Cased', `IF(REGEXMATCH({{${day}}}, '(?i:2)'), 'unprotected', '')`, null);
		const config = { x: day, y: mail, agg: 'sum' as const, bucket: 'day' as const };
		const chart = createView(ws, table.id, { name: 'Mails', type: 'chart', config });
		commit(chart.changes);
		commit(
			insertRows(ws, table.id, [{ [note]: 'jo@e2e.test', [search]: 'jo', [day]: today }]).changes
		);

		const other = createTable(ws, base.id, 'Weights', [{ name: 'Kg', type: 'number' }], () =>
			defaultViews(names.en)
		);
		commit(other.changes);
		const [kg] = other.fieldIds;
		commit(
			addField(ws, other.id, {
				name: 'Double',
				type: 'formula',
				expr: `{{${kg}}} * 2`,
				result: 'number'
			}).changes
		);
		commit(insertRows(ws, other.id, [{ [kg]: 70 }]).changes);
		return { sets: table.id, mails: chart.id };
	});
	await page.goto(tablePath(sets));
	await expect(cell(page, 'unprotected')).toBeVisible();
	const guest = await join(browser, pageErrors);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);
	await guest.page.goto(tablePath(sets));
	await editCell(guest.page, 'jo@e2e.test', planted);
	const sent = synced(guest.page);
	await editCell(guest.page, 'jo', fragile);
	await sent;

	const watched = async (owner: Page): Promise<void> => {
		await owner.addInitScript(() => {
			const seen = window as unknown as { gap: number; flashed: boolean };
			let last = performance.now();
			seen.gap = 0;
			seen.flashed = false;
			setInterval(() => {
				seen.gap = Math.max(seen.gap, performance.now() - last);
				last = performance.now();
			}, 20);
			new MutationObserver(() => {
				seen.flashed ||= document.body?.innerText.includes('unprotected') ?? false;
			}).observe(document, { childList: true, subtree: true, characterData: true });
		});
	};
	const holds = async (owner: Page, when: string): Promise<void> => {
		const { gap, flashed } = await owner.evaluate(() => {
			const seen = window as unknown as { gap: number; flashed: boolean };
			return { gap: seen.gap, flashed: seen.flashed };
		});
		expect(gap, `${when}: the longest the page held still`).toBeLessThan(6_000);
		expect(flashed, `${when}: a value of the other engine showed`).toBe(false);
	};
	const answers = async (owner: Page, when: string): Promise<void> => {
		await owner.goto(tablePath(sets));
		await expect(cell(owner, planted), when).toBeVisible();
		await expect(cell(owner, String(planted.length)), when).toBeVisible();
		const problems = owner.getByRole('alert');
		for (const name of ['Is mail', 'Found']) {
			await expect(problems, when).toContainText(
				`${name} can't be calculated: the formula takes too long`
			);
		}
		await holds(owner, when);

		await owner.goto('/app');
		await expect(owner.getByRole('link', { name: 'Sets' }), when).toBeVisible();
		await holds(owner, `${when}, home`);
		await owner.getByRole('link', { name: 'Weights' }).click();
		await showRows(owner);
		await expect(cell(owner, '140'), when).toBeVisible();
		await expect(owner.getByRole('alert'), when).toHaveCount(0);

		await owner.goto(tablePath(sets, mails));
		await expect(
			owner.getByRole('banner').getByRole('button', { name: 'More' }),
			when
		).toBeVisible();
		await holds(owner, `${when}, chart`);
	};

	await watched(page);
	await sync(page);
	await answers(page, 'after a reload');

	await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
	await answers(page, 'offline');
	await page.unroute('**/api/**');

	const removed = await context.request.delete(`/api/shares/${sets}`, {
		data: { email: guest.account.email }
	});
	expect(removed.ok(), 'removing the editor').toBe(true);
	await answers(page, 'the editor removed');

	const { baseURL, viewport, hasTouch, isMobile } = test.info().project.use;
	const again = await browser.newContext({
		baseURL,
		viewport,
		hasTouch,
		isMobile,
		locale: 'en-US'
	});
	await signIn(again, account);
	const fresh = await again.newPage();
	watchErrors(fresh, pageErrors);
	await watched(fresh);
	await answers(fresh, 'a fresh sign-in');
	await again.close();
	await guest.context.close();
});

test('the day’s mails to an address used up are said, and sending again is not offered', async ({
	page,
	context,
	account,
	pageErrors
}) => {
	void account;
	void pageErrors;
	const email = freshEmail();
	await page.goto(await seedSets(context));
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, email, 'Can view');
	await tableMenu(page, 'Share');
	const again = dialog(page).getByRole('button', { name: `Send the invitation to ${email} again` });
	const said = dialog(page).getByRole('alert');
	const spent = `No more emails to ${email} today. You can send the invitation again tomorrow.`;
	await again.click();
	await expect(said).toContainText('couldn’t be sent again');
	await again.click();
	await expect(said).toHaveText(spent);
	await expect(again).toHaveAttribute('aria-disabled', 'true');

	await page.keyboard.press('Escape');
	await tableMenu(page, 'Share');
	await expect(said).toHaveCount(0);
	await again.click({ force: true });
	await expect(said).toHaveText(spent);
});

test('a withdrawn invitation accepted from the home says so, and its line goes', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await invite(page, guest.account.email, 'Can view');
	await guest.page.goto('/app');
	await expect(waiting(guest.page).getByRole('button', { name: 'Accept' })).toBeVisible();

	await tableMenu(page, 'Share');
	await dialog(page)
		.getByRole('button', { name: `Remove ${guest.account.email}` })
		.click();
	await expect(dialog(page).getByRole('list')).toHaveCount(0);

	// The refusal is a 404 the browser logs.
	guest.page.removeAllListeners('console');
	await waiting(guest.page).getByRole('button', { name: 'Accept' }).click();
	await expect(
		guest.page.getByRole('status').filter({ hasText: 'This invitation no longer exists.' })
	).toBeVisible();
	await expect(waiting(guest.page)).toHaveCount(0);
	await expect(guest.page.locator('body')).not.toContainText('another address');
	await guest.context.close();
});

test('an editor’s row is dated though the shared form leaves the date out', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const seeded = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'text' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [date, exercise, kg] = table.fieldIds;
		const entry = createView(ws, table.id, {
			name: 'Log',
			type: 'entry',
			config: { fields: [exercise, kg] }
		});
		commit(entry.changes);
		return { path: tablePath(table.id, entry.id), date, exercise };
	});
	const guest = await join(browser, pageErrors);
	const first = synced(page);
	await page.goto(seeded.path);
	await first;
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);

	await guest.page.goto(seeded.path);
	await guest.page.getByRole('combobox', { name: 'Exercise' }).fill('Deadlift');
	await guest.page.getByRole('textbox', { name: 'Kg' }).fill('100');
	await guest.page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(guest.page.getByRole('textbox', { name: 'Kg' })).toHaveValue('');

	const stored = async (): Promise<unknown> => {
		const response = await context.request.post('/api/sync', {
			data: { watermark: 0, push: [] }
		});
		const { records } = (await response.json()) as {
			records: { data: Record<string, unknown> }[];
		};
		return records.find((rec) => rec.data[seeded.exercise] === 'Deadlift')?.data[seeded.date];
	};
	await expect.poll(stored).toBe(new Date().toISOString().slice(0, 10));
	await guest.context.close();
});

test('a shared table moved to another space stays with its guest', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	const path = await seedSets(context);
	const guest = await join(browser, pageErrors);
	await page.goto(path);
	await invite(page, guest.account.email, 'Can edit rows');
	await accept(guest.page);

	await tableMenu(page, 'Move to…');
	const asked = page.getByRole('dialog');
	await asked.getByRole('button', { name: 'New space' }).click();
	await asked.getByRole('textbox').fill('Perso');
	const sent = synced(page);
	await asked.getByRole('textbox').press('Enter');
	await sent;

	const edited = synced(page);
	await editCell(page, 'Squat', 'Front squat');
	await edited;

	await guest.page.goto(path);
	await expect(cell(guest.page, 'Front squat')).toBeVisible();
	await guest.context.close();
});
