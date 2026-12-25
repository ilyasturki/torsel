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
import { cell, expect, seed, seedLifts, syncFromSource, tablePath, test, undo } from './harness.ts';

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
function seedStock(request: APIRequestContext): Promise<string> {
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
				Array.from({ length: DAYS * PER_DAY }, (_, at): Record<string, Value> => {
					const [what, where] = ITEMS[at % ITEMS.length];
					const on = Math.floor(at / PER_DAY);
					return {
						[item]: what,
						[shelf]: where,
						[day]: `2026-03-${String(on + 2).padStart(2, '0')}`,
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
		await header(page, 'Day').getByRole('button', { name: 'Day' }).first().click();
		await expect(page.getByRole('menuitem', { name: /Sort/u }).first()).toBeVisible();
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

	test('changes a shared value on all its rows', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		await page.getByRole('button', { name: 'Depot North' }).click();
		await page.getByRole('textbox', { name: 'Depot' }).fill('South');
		await page.getByRole('button', { name: 'Change 60 rows' }).click();
		await expect(page.getByRole('button', { name: 'Depot South' })).toBeVisible();
	});
});
