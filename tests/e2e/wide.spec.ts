import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { toStored } from '../../src/lib/core/formula.ts';
import type { Value } from '../../src/lib/core/model.ts';
import names from '../../src/lib/i18n/names.ts';
import {
	cell,
	columnMenu,
	expect,
	newAccount,
	openTable,
	seed,
	seedLifts,
	signIn,
	syncFromSource,
	tableMenu,
	tablePath,
	test,
	undo,
	watchErrors
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

const ITEMS = [
	['Pear', 'Cold'],
	['Bread', 'Dry'],
	['Milk', 'Cold'],
	['Rice', 'Dry']
];
const DAYS = 10;
const PER_DAY = 6;

/** Ten days of deliveries, six a day: a shelf follows its item, a driver their day. */
function seedStock(request: APIRequestContext, days = DAYS): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Shop');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Stock',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Shelf', type: 'text' },
				{ name: 'Day', type: 'date' },
				{ name: 'Driver', type: 'text' },
				{ name: 'Units', type: 'number' },
				{ name: 'Price', type: 'number' },
				{ name: 'Total', type: 'formula', expr: 'Units * Price' },
				{ name: 'Depot', type: 'text' },
				{ name: 'Remark', type: 'text' },
				{ name: 'Batch', type: 'text' }
			],
			() => defaultViews(names.en).filter((view) => view.type === 'grid')
		);
		commit(table.changes);
		const made = ws.fields(table.id);
		const [item, shelf, day, driver, units, price, total, depot, , batch] = table.fieldIds;
		commit(updateRecord(ws, total, { expr: toStored('Units * Price', made) }));
		commit(
			insertRows(
				ws,
				table.id,
				Array.from({ length: days * PER_DAY }, (_, at): Record<string, Value> => {
					const [what, where] = ITEMS[at % ITEMS.length];
					const on = Math.floor(at / PER_DAY);
					return {
						[item]: what,
						[shelf]: where,
						[day]: new Date(Date.UTC(2026, 2, on + 2)).toISOString().slice(0, 10),
						[driver]: `Driver ${on + 1}`,
						[units]: 2 + (at % 7),
						[price]: 3 + (at % 5),
						[depot]: 'North',
						[batch]: `B-${at + 1}`
					};
				})
			).changes
		);
		return tablePath(table.id);
	});
}

const header = (page: Page, name: string): Locator =>
	page.getByRole('columnheader', { name, exact: true });
const columns = async (page: Page): Promise<string[]> =>
	(await page.getByRole('columnheader').locator('span.truncate').allTextContents()).map((text) =>
		text.trim()
	);
const day = (page: Page, date: string): Locator => page.locator(`[data-day="${date}"]`);
const lines = (page: Page): Locator =>
	onPhone() ? page.getByRole('heading', { name: /Driver/u }) : page.locator('[data-day]');
const board = (page: Page, name: string): Locator => page.getByRole('region', { name });
const openRow = (page: Page, at: number): Promise<void> =>
	page.getByRole('button', { name: 'Open row' }).nth(at).click();
const tickRow = (page: Page, at: number): Promise<void> =>
	page.getByRole('checkbox', { name: `Tick ${at}`, exact: true }).click();

test.describe('a wide table on a desktop', () => {
	test.skip(onPhone, 'the phone lists rows');

	test('says nothing twice, and shows it again on demand', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(day(page, '2026-03-02')).toContainText('Driver 1');
		expect(await columns(page)).toEqual(['Item', 'Units × Price', 'Batch']);
		await expect(page.getByRole('button', { name: 'Depot North' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remark', exact: true })).toBeVisible();
		await expect(page.getByRole('gridcell', { name: '2 × 3 = 6' }).first()).toBeVisible();

		await page.getByRole('button', { name: 'Show Shelf' }).click();
		expect(await columns(page)).toEqual(['Item', 'Shelf', 'Units × Price', 'Batch']);
		await page.getByRole('button', { name: 'Fold Item back' }).click();
		expect(await columns(page)).toEqual(['Item', 'Units × Price', 'Batch']);
	});

	test('keeps what it says once while a new row is typed', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await expect(header(page, 'Depot')).toHaveCount(0);
		await page.getByRole('button').filter({ hasText: 'New row' }).last().click();
		await page.keyboard.type('Salt');
		await page.keyboard.press('Tab');
		await expect(page.getByText('7 rows')).toBeVisible();
		await expect(header(page, 'Depot')).toHaveCount(0);

		await page.locator('#grid-cell-0-0').click();
		await expect(header(page, 'Depot')).toBeVisible();
	});

	test('keeps what it says once while an inserted row is typed', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await expect(header(page, 'Depot')).toHaveCount(0);
		await page.locator('#grid-cell-0-0').click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Insert row below' }).click();
		await expect(page.getByText('7 rows')).toBeVisible();
		await expect(header(page, 'Depot')).toHaveCount(0);

		await page.locator('#grid-cell-0-0').click();
		await expect(header(page, 'Depot')).toBeVisible();
	});

	test('keeps its columns through a search and a filter, and brings one back when a row breaks its rule', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(day(page, '2026-03-02')).toBeVisible();
		await page.keyboard.press('ControlOrMeta+f');
		await page.getByRole('textbox', { name: 'Find' }).fill('Dry');
		await expect(page.getByText('1 of 30')).toBeVisible();
		await page.getByRole('textbox', { name: 'Find' }).fill('North');
		await expect(page.getByText(/^1 of \d+$/u)).toBeVisible();
		expect(await columns(page)).toEqual(['Item', 'Units × Price', 'Batch']);
		await page.keyboard.press('Escape');

		await cell(page, 'Pear').first().dblclick();
		await page.getByRole('gridcell').getByRole('textbox').fill('Bread');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: 'Show Shelf' })).toHaveCount(0);
		expect(await columns(page)).toEqual(['Item', 'Shelf', 'Units × Price', 'Batch']);
	});

	test('a date line opens into columns, where the date sorts', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await day(page, '2026-03-02').hover();
		await day(page, '2026-03-02').getByRole('button', { name: 'As columns' }).click();
		await expect(day(page, '2026-03-02')).toHaveCount(0);
		expect(await columns(page)).toEqual(['Item', 'Day', 'Driver', 'Units × Price', 'Batch']);
		await columnMenu(page, 'Day', 'Sort descending');
		await expect(page.locator('[data-r="0"]').first().locator('..')).toContainText('B-55');
		await page.getByRole('button', { name: 'Fold Day back' }).click();
		await expect(page.locator('[data-day]').first()).toHaveAttribute('data-day', '2026-03-11');
	});

	test('sorted by something else, the date is a column again', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(day(page, '2026-03-02')).toBeVisible();
		await columnMenu(page, 'Batch', 'Sort descending');
		await expect(page.locator('[data-day]')).toHaveCount(0);
		await expect(header(page, 'Day')).toBeVisible();
		await undo(page);
		await expect(day(page, '2026-03-02')).toBeVisible();
	});

	test('hides and groups its columns, each undone', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await columnMenu(page, 'Batch', 'Hide');
		await expect(header(page, 'Batch')).toHaveCount(0);
		await undo(page);
		await expect(header(page, 'Batch')).toBeVisible();

		await columnMenu(page, 'Item', 'Group rows');
		await expect(page.locator('[data-day]')).toHaveCount(0);
		await expect(header(page, 'Day')).toBeVisible();
		await undo(page);
		await expect(day(page, '2026-03-02')).toBeVisible();
	});

	test('« All columns » gives the plain grid back, and is remembered', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		const all = page.getByRole('button', { name: 'All columns' });
		await all.click();
		await expect(all).toHaveAttribute('aria-pressed', 'true');
		const plain = [
			'Item',
			'Shelf',
			'Day',
			'Driver',
			'Units',
			'Price',
			'Total',
			'Depot',
			'Remark',
			'Batch'
		];
		await expect.poll(async () => (await columns(page)).toSorted()).toEqual(plain.toSorted());
		await expect(page.getByRole('checkbox', { name: 'Tick 1', exact: true })).toHaveCount(0);
		await page.reload();
		await expect(all).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(async () => (await columns(page)).length).toBe(plain.length);
		await all.click();
		await expect(day(page, '2026-03-02')).toBeVisible();
	});

	test('finds a hidden column by its name or by a value', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		const find = page.getByRole('button', { name: 'Find a column' });
		await find.click();
		await page.getByRole('combobox', { name: 'Find a column' }).fill('North');
		await expect(page.getByRole('option')).toHaveText([/Depot\s*North/u]);
		await page.keyboard.press('Enter');
		await expect(header(page, 'Depot')).toBeInViewport();
		await find.click();
		await page.getByRole('combobox', { name: 'Find a column' }).fill('shel');
		await page.getByRole('option', { name: /Shelf/u }).click();
		await expect(header(page, 'Shelf')).toBeInViewport();
	});

	test('a product opens on its first figure when typed into', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await page.getByRole('gridcell', { name: '2 × 3 = 6' }).first().click();
		await page.keyboard.type('9');
		await page.keyboard.press('Enter');
		expect(await columns(page)).toContain('Units');
		await expect(cell(page, '27').first()).toBeVisible();
	});

	test('a pasted range lands on the columns in sight and no other', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await cell(page, 'Bread').first().click();
		await page.keyboard.press('Shift+ArrowRight');
		await page.keyboard.press('ControlOrMeta+c');
		await cell(page, 'Pear').first().click();
		await page.keyboard.press('ControlOrMeta+v');
		await expect(page.getByRole('status')).toContainText('1 value doesn');

		// The shelf stayed the pear's: it breaks the rule, so its column is back.
		await expect(header(page, 'Shelf')).toBeVisible();
		const first = page.getByRole('row').filter({ has: page.locator('[data-r="0"]') });
		await expect(first).toContainText(/Bread\s*Cold\s*2 × 3 = 6/u);
	});

	test('a row stands beside its list, and the arrows go to the next', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await openRow(page, 0);
		await expect(board(page, 'Pear')).toBeFocused();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(board(page, 'Pear').getByLabel('Batch')).toHaveValue('B-1');
		await page.keyboard.press('ArrowDown');
		await expect(board(page, 'Bread').getByLabel('Batch')).toHaveValue('B-2');

		await board(page, 'Bread').getByLabel('Batch').fill('B-200');
		await page.getByRole('button', { name: /^Milk/u }).first().click();
		await expect(board(page, 'Milk')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(board(page, 'Milk')).toHaveCount(0);
		await expect(cell(page, 'B-200')).toBeVisible();
	});

	test('two ticked rows are compared, what differs first', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await tickRow(page, 1);
		await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeDisabled();
		await expect(page.getByText('Tick another row')).toBeVisible();
		await tickRow(page, 2);
		const desk = board(page, '2 rows');
		await expect(desk.locator('[data-differs="Shelf"]')).toContainText(/Cold\s*Dry/u);
		await expect(desk.locator('[data-differs="Depot"]')).toHaveCount(0);
		await expect(desk.getByText('North')).toHaveCount(0);
		await desk.getByRole('button', { name: 'Same for all 2' }).click();
		await expect(desk.getByText('North')).toBeVisible();
		await page.getByRole('checkbox', { name: 'Tick Milk' }).first().click();
		await expect(board(page, '3 rows')).toBeVisible();
		await board(page, '3 rows').getByRole('button', { name: 'Leave Milk out' }).click();
		await board(page, '2 rows').getByRole('button', { name: 'Leave Bread out' }).click();
		await expect(board(page, 'Pear')).toBeVisible();
	});

	test('a shared value changes on all its rows, with one undo', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await day(page, '2026-03-02').getByRole('button', { name: 'Driver Driver 1' }).click();
		await page.getByRole('textbox', { name: 'Driver' }).fill('Ana');
		await page.getByRole('button', { name: 'Change 6 rows' }).click();
		await expect(day(page, '2026-03-02')).toContainText('Ana');
		await expect(day(page, '2026-03-03')).toContainText('Driver 2');
		await undo(page);
		await expect(day(page, '2026-03-02')).toContainText('Driver 1');

		await page.getByRole('button', { name: 'Depot North' }).click();
		await page.getByRole('textbox', { name: 'Depot' }).fill('South');
		await page.getByRole('button', { name: 'Change 60 rows' }).click();
		await expect(page.getByRole('button', { name: 'Depot South' })).toBeVisible();
	});

	test('a synced table shows shared values and changes none', async ({
		page,
		context,
		account
	}) => {
		const path = await seedStock(context.request);
		syncFromSource(account, 'Stock', ['Item', 'Shelf', 'Day', 'Driver', 'Depot']);
		await page.goto(path);
		await expect(day(page, '2026-03-02')).toContainText('Driver 1');
		await expect(day(page, '2026-03-02').getByRole('button', { name: /Driver/u })).toHaveCount(0);
		await page.getByRole('button', { name: 'Depot North' }).click();
		await expect(page.getByRole('button', { name: /^Change/u })).toHaveCount(0);
		await expect(header(page, 'Depot')).toBeVisible();
	});
});

test('an ordinary table keeps its plain grid', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();
	await expect(page.getByRole('button', { name: 'All columns' })).toHaveCount(0);
	await expect(page.getByRole('checkbox')).toHaveCount(0);
});

test.describe('a wide table on a phone', () => {
	test.skip(() => !onPhone(), 'the desktop has the grid');

	test('lists rows under their date, and compares two', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(page.getByRole('heading', { name: /Driver 10/u })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Depot North' })).toBeVisible();
		const row = (batch: string): Locator =>
			page.locator('[data-row]').filter({ hasText: batch }).getByRole('button');
		await expect(row('B-60')).toContainText('5 × 7 = 35');
		await row('B-60').click({ button: 'right' });
		await page.getByRole('dialog').getByRole('button', { name: 'Compare' }).click();
		await expect(page.getByText('Tick another row')).toBeVisible();
		await row('B-59').click();
		await page.getByRole('button', { name: 'Compare 2 rows' }).click();
		const sheet = page.getByRole('dialog', { name: '2 rows' });
		await expect(sheet.locator('[data-differs="Batch"]')).toContainText('B-60');
		await expect(sheet.locator('[data-differs="Depot"]')).toHaveCount(0);
	});

	test('keeps rows under the finger all the way down a long list', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 60));
		const rows = page.locator('[data-row]');
		await expect(rows.first()).toContainText('B-360');
		for (const part of [0.3, 0.6, 1]) {
			await rows.first().evaluate((row, share) => {
				const list = row.parentElement as HTMLElement;
				list.scrollTop = list.scrollHeight * share;
			}, part);
			await expect
				.poll(() =>
					page.evaluate(() => {
						const at = document.elementsFromPoint(innerWidth / 2, innerHeight / 2);
						return at.some((node) => node.closest('[data-row], h2') !== null);
					})
				)
				.toBe(true);
		}
		await expect(rows.filter({ hasText: /B-1\b/u })).toBeInViewport();
	});

	test('changes a shared value on all its rows', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await page.getByRole('button', { name: 'Depot North' }).click();
		await page.getByRole('textbox', { name: 'Depot' }).fill('South');
		await page.getByRole('button', { name: 'Change 60 rows' }).click();
		await expect(page.getByRole('button', { name: 'Depot South' })).toBeVisible();
	});
});

async function expectLocked(page: Page): Promise<void> {
	const depot = page.getByRole('button', { name: 'Depot North' });
	if (onPhone()) {
		await expect(depot).toBeDisabled();
		return;
	}
	await depot.click();
	await expect(header(page, 'Depot')).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Depot' })).toHaveCount(0);
}

test('a viewer reads shared values and changes none', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedStock(context.request);
	await page.goto(path);
	const guest = newAccount();
	const { baseURL, viewport, hasTouch, isMobile } = test.info().project.use;
	const other = await browser.newContext({ baseURL, viewport, hasTouch, isMobile });
	await signIn(other, guest);
	const invited = await context.request.put(`/api/shares/${path.split('/').pop()?.split('?')[0]}`, {
		data: { email: guest.email, role: 'viewer' }
	});
	expect(invited.ok()).toBe(true);
	const their = await other.newPage();
	watchErrors(their, pageErrors);
	await their.goto('/app');
	await their.getByRole('button', { name: 'Accept', exact: true }).click();
	await openTable(their, `Stock, Shared by ${account.email}`);
	await expect(lines(their).first()).toBeVisible();
	await expect(lines(their).getByRole('button', { name: /Driver/u })).toHaveCount(0);
	await expectLocked(their);
	await other.close();
});

test('a published wide table reads the same, and changes nothing', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	void account;
	await page.goto(await seedStock(context.request));
	await tableMenu(page, 'Publish to web');
	const dialog = page.getByRole('dialog', { name: 'Publish to web' });
	await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
	const link = dialog.getByRole('textbox', { name: 'Link' });
	await expect(link).toHaveValue(/\/v\//u);
	const { viewport, hasTouch, isMobile } = test.info().project.use;
	const other = await browser.newContext({ viewport, hasTouch, isMobile });
	const their = await other.newPage();
	watchErrors(their, pageErrors);
	await their.goto(await link.inputValue());
	await expect(lines(their).first()).toBeVisible();
	await expect(their.getByRole('button', { name: 'Depot North' })).toBeVisible();
	await expect(lines(their).getByRole('button', { name: /Driver/u })).toHaveCount(0);
	await expectLocked(their);
	await other.close();
});

test.describe('fr-FR', () => {
	test.use({ locale: 'fr-FR' });

	test('a wide table speaks French', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(page.getByText('Toutes les lignes', { exact: true })).toBeVisible();
		await expect(page.getByText('Colonnes vides', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Depot North' }).click();
		await page.getByRole('textbox', { name: 'Depot' }).fill('South');
		await expect(page.getByRole('button', { name: 'Changer 60 lignes' })).toBeVisible();
	});
});
