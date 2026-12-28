import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

const PHOTO = readFileSync(join(import.meta.dirname, 'images/poster.jpg'));

/** Two cans that differ in everything, neither with a photo yet. */
function seedCans(request: APIRequestContext): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Pantry');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Cans',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Count', type: 'number' },
				{ name: 'Photo', type: 'image' }
			],
			() => [{ name: names.en.views.grid, type: 'grid', config: {} }]
		);
		commit(table.changes);
		const [name, count] = table.fieldIds;
		commit(
			insertRows(ws, table.id, [
				{ [name]: 'Apple', [count]: 3 },
				{ [name]: 'Plum', [count]: 8 }
			]).changes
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
const comparison = (page: Page): Locator =>
	page.getByRole(onPhone() ? 'dialog' : 'region', { name: 'Compare' });
/** The compared rows' cells for one column. */
const line = (page: Page, name: string): Locator =>
	comparison(page).locator(`tr[data-line="${name}"]`).getByRole('gridcell');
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
		await page.getByRole('button', { name: 'All columns' }).click();
		await page.getByRole('button', { name: 'Fold columns' }).click();
		expect(await columns(page)).toEqual(['Item', 'Units × Price', 'Batch']);

		await page.getByRole('button', { name: 'Depot North' }).click();
		await expect(header(page, 'Depot')).toBeVisible();
	});

	async function stays(page: Page, batch: string): Promise<void> {
		const older = page.getByRole('gridcell', { name: batch, exact: true });
		const before = await older.boundingBox();
		await older.click();
		await expect(older).toHaveAttribute('aria-selected', 'true');
		expect(await older.boundingBox()).toEqual(before);
		await expect(header(page, 'Depot')).toHaveCount(0);
	}

	test('after a new row, moves no cell and states nothing false', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await expect(page.getByText('All rows', { exact: true })).toBeVisible();
		await page.getByRole('button').filter({ hasText: 'New row' }).last().click();
		await page.keyboard.type('Salt');
		await page.keyboard.press('Enter');
		await expect(page.getByText('7 rows')).toBeVisible();
		await expect(header(page, 'Depot')).toHaveCount(0);
		await expect(page.getByText('All rows', { exact: true })).toHaveCount(0);
		await expect(page.getByText('Other rows', { exact: true })).toBeVisible();

		await stays(page, 'B-3');
		await page.keyboard.press('Escape');
		await expect(header(page, 'Depot')).toBeVisible();
	});

	test('after an inserted row, moves no cell and states nothing false', async ({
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
		await expect(page.getByText('Other rows', { exact: true })).toBeVisible();

		await stays(page, 'B-3');
		await page.keyboard.press('Escape');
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
		await page.keyboard.press('ControlOrMeta+h');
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

	test('every column sorts by date, and folds back into date lines', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await page.getByRole('button', { name: 'All columns' }).click();
		await expect(day(page, '2026-03-02')).toHaveCount(0);
		await columnMenu(page, 'Day', 'Sort descending');
		await expect(page.locator('[data-r="0"]').first().locator('..')).toContainText('B-55');
		await page.getByRole('button', { name: 'Fold columns' }).click();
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
		const all = page.getByRole('button', { name: /^(All|Fold) columns$/u });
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
		await page.reload();
		await expect(all).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(async () => (await columns(page)).length).toBe(plain.length);
		await all.click();
		await expect(day(page, '2026-03-02')).toBeVisible();
	});

	test('finds a hidden column by its name or by a value', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedStock(context.request));
		const find = page.getByRole('banner').getByRole('button', { name: 'Search', exact: true });
		const box = page.getByRole('combobox', { name: 'Search' });
		await find.click();
		await box.fill('depot');
		await page.getByRole('option', { name: /Depot/u }).first().click();
		await expect(header(page, 'Depot')).toBeInViewport();
		await find.click();
		await box.fill('shel');
		await page.getByRole('option', { name: /Shelf/u }).first().click();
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

	test('ticked rows are compared over the live table, and the ticks drive the panel', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		const panel = comparison(page);
		await tickRow(page, 1);
		await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(0);
		await tickRow(page, 2);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		await expect(panel.getByRole('heading', { name: '2 rows' })).toBeVisible();
		await expect(panel.getByRole('rowheader').first()).toHaveText('Item');
		await expect(line(page, 'Shelf')).toHaveText([/Cold/u, /Dry/u]);
		await expect(line(page, 'Depot')).toHaveText([/North/u]);

		await tickRow(page, 3);
		await expect(line(page, 'Item')).toHaveText([/Pear/u, /Bread/u, /Milk/u]);
		await panel.getByRole('button', { name: 'Leave Milk out' }).click();
		await expect(line(page, 'Item')).toHaveText([/Pear/u, /Bread/u]);
		await expect(page.getByRole('checkbox', { name: 'Tick 3', exact: true })).not.toBeChecked();
		await tickRow(page, 2);
		await expect(panel.getByRole('gridcell', { name: 'Item' })).toHaveText('Pear');
		await tickRow(page, 2);

		await page.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(panel).toHaveCount(0);
		await expect(page.getByRole('checkbox', { name: 'Tick 1', exact: true })).toBeChecked();
		await expect(page.getByRole('checkbox', { name: 'Tick 2', exact: true })).toBeChecked();
	});

	test('ten rows stand side by side, a value they share said once', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		for (let at = 1; at <= 10; at += 1) await tickRow(page, at);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		await expect(line(page, 'Batch')).toHaveCount(10);
		await expect(line(page, 'Depot')).toHaveText([/North/u]);
		await line(page, 'Batch').last().click();
		await expect(line(page, 'Batch').last()).toBeInViewport();
	});

	test('a merged cell writes every compared row, and one undo takes it back', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await tickRow(page, 1);
		await tickRow(page, 2);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		const inTable = page.getByRole('row').filter({ has: page.locator('[data-r="0"]') });

		await line(page, 'Depot').dblclick();
		await comparison(page).getByRole('textbox', { name: 'Depot' }).fill('South');
		await page.keyboard.press('Enter');
		await expect(line(page, 'Depot')).toHaveText([/South/u]);
		await expect(inTable).toContainText('South');
		await undo(page);
		await expect(line(page, 'Depot')).toHaveText([/North/u]);
		await expect(cell(page, 'South')).toHaveCount(0);
	});

	test('a title the compared rows share is their name, and edits there', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await tickRow(page, 1);
		await tickRow(page, 5);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		const name = comparison(page).getByRole('gridcell', { name: 'Item' });
		await expect(name).toHaveText('Pear');
		await expect(line(page, 'Item')).toHaveCount(0);
		await name.dblclick();
		await comparison(page).getByRole('textbox', { name: 'Item' }).fill('Quince');
		await page.keyboard.press('Enter');
		await expect(name).toHaveText('Quince');
		await expect(cell(page, 'Quince')).toHaveCount(2);
		await undo(page);
		await expect(name).toHaveText('Pear');
		await expect(cell(page, 'Quince')).toHaveCount(0);
	});

	test('compared cells select, calculate and fill; a formula only calculates', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await tickRow(page, 1);
		await tickRow(page, 2);
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		const panel = comparison(page);
		const units = line(page, 'Units');
		const total = line(page, 'Total');

		await total.first().click();
		await total.last().click({ modifiers: ['Shift'] });
		await expect(panel.getByRole('button', { name: 'Sum 18' })).toBeVisible();
		await page.keyboard.press('Delete');
		await total.first().dblclick();
		await expect(panel.getByRole('textbox')).toHaveCount(0);
		await expect(total).toHaveText(['6', '12']);

		await units.first().click();
		await units.last().click({ modifiers: ['Shift'] });
		await expect(panel.getByRole('button', { name: 'Average 2.5' })).toBeVisible();
		await page.keyboard.type('9');
		await expect(panel).toContainText('fills the 2 cells');
		await page.keyboard.press('ControlOrMeta+Enter');
		await expect(units).toHaveText(['9']);
		await expect(total).toHaveText(['27', '36']);
		await undo(page);
		await expect(units).toHaveText(['2', '3']);

		await units.first().click();
		await page.keyboard.press('Shift+ArrowRight');
		await page.keyboard.press('Escape');
		await expect(panel).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
	});

	test('rows with nothing in common are compared, and their empty photo fills both', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedCans(context.request));
		await cell(page, 'Apple').click();
		await cell(page, 'Plum').click({ modifiers: ['Shift'] });
		await cell(page, 'Plum').click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Tick 2 rows' }).click();
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		await expect(line(page, 'Name')).toHaveText([/Apple/u, /Plum/u]);
		await expect(line(page, 'Count')).toHaveText(['3', '8']);
		await expect(line(page, 'Photo')).toHaveCount(1);

		await line(page, 'Photo').click();
		await page.keyboard.press('Enter');
		const sheet = page.getByRole('dialog', { name: 'Photo' });
		await sheet.locator('input[type="file"]:not([capture])').setInputFiles({
			name: 'can.jpg',
			mimeType: 'image/jpeg',
			buffer: PHOTO
		});
		await expect(sheet.getByRole('button', { name: 'can.jpg', exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		const thumbs = page.locator('td[data-c] img');
		await expect(thumbs).toHaveCount(2);
		await expect(line(page, 'Photo').getByRole('img')).toHaveCount(1);
		await undo(page);
		await expect(thumbs).toHaveCount(0);
		await expect(line(page, 'Photo').getByRole('img')).toHaveCount(0);
	});

	test('the bottom line adds up the selected cells and copies one, moving no cell', async ({
		page,
		context,
		account
	}) => {
		void account;
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.goto(await seedStock(context.request, 1));
		await page.getByRole('button', { name: 'All columns' }).click();
		const first = page.getByRole('gridcell', { name: 'B-1', exact: true });
		const before = await first.boundingBox();
		await page.locator('#grid-cell-0-4').click();
		await page.keyboard.press('Shift+ArrowDown');
		await expect(page.getByRole('button', { name: 'Average 2.5' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Cells 2' })).toBeVisible();
		await page.getByRole('button', { name: 'Sum 5' }).click();
		await expect(page.getByText('Sum copied')).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('5');
		expect(await first.boundingBox()).toEqual(before);
	});

	test('ticked rows are counted and deleted together, with one undo', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await tickRow(page, 1);
		await tickRow(page, 2);
		const bar = page.getByRole('toolbar', { name: '2 rows' });
		await bar.getByRole('button', { name: 'Delete' }).click();
		await expect(cell(page, 'B-1')).toHaveCount(0);
		await expect(cell(page, 'B-2')).toHaveCount(0);
		await expect(bar).toHaveCount(0);
		await undo(page);
		await expect(cell(page, 'B-2')).toBeVisible();
	});

	test('keeps the rows that hold what a cell holds, and stops filtering an empty result', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request, 1));
		await cell(page, 'Milk').click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Keep “Milk”' }).click();
		await expect(cell(page, 'Bread')).toHaveCount(0);
		await cell(page, 'Milk').click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Delete row' }).click();
		await expect(page.getByText('No rows', { exact: true })).toBeVisible();
		await page.getByRole('grid').getByRole('button', { name: 'Stop filtering' }).click();
		await expect(cell(page, 'Bread').first()).toBeVisible();
	});

	test('a synced table says its shared values once', async ({ page, context, account }) => {
		const path = await seedStock(context.request);
		syncFromSource(account, 'Stock', ['Item', 'Shelf', 'Day', 'Driver', 'Depot']);
		await page.goto(path);
		await expect(day(page, '2026-03-02')).toContainText('Driver 1');
		await page.getByRole('button', { name: 'Depot North' }).click();
		await expect(header(page, 'Depot')).toBeVisible();
	});
});

test('an ordinary table keeps its plain grid', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();
	await expect(page.getByRole('button', { name: 'All columns' })).toHaveCount(0);
});

test.describe('a wide table on a phone', () => {
	test.skip(() => !onPhone(), 'the desktop has the grid');

	test('lists rows under their date, and compares two full screen, where a tap edits', async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedStock(context.request));
		await expect(page.getByRole('heading', { name: /Driver 10/u })).toBeVisible();
		await expect(page.getByText(/Depot\s*North/u)).toBeVisible();
		const row = (batch: string): Locator =>
			page.locator('[data-row]').filter({ hasText: batch }).getByRole('button');
		await expect(row('B-60')).toContainText('5 × 7 = 35');
		await row('B-60').click({ button: 'right' });
		await page.getByRole('dialog').getByRole('button', { name: 'Tick, to compare' }).click();
		await row('B-59').click();
		await page.getByRole('button', { name: 'Compare', exact: true }).click();
		const sheet = page.getByRole('dialog', { name: 'Compare' });
		await expect(line(page, 'Batch')).toContainText(['B-60', 'B-59']);
		await expect(line(page, 'Depot')).toHaveCount(1);
		// The dock under the page is covered too.
		expect(await sheet.boundingBox()).toMatchObject({ x: 0, y: 0, ...page.viewportSize() });
		expect(
			await page.evaluate(
				() =>
					document.elementFromPoint(innerWidth / 2, innerHeight - 30)?.closest('[role=dialog]') !==
					null
			)
		).toBe(true);

		await line(page, 'Total').first().tap();
		await expect(sheet.getByRole('textbox')).toHaveCount(0);
		await line(page, 'Depot').tap();
		await sheet.getByRole('textbox', { name: 'Depot' }).fill('South');
		await page.keyboard.press('Enter');
		await expect(line(page, 'Depot')).toHaveText([/South/u]);
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(line(page, 'Depot')).toHaveText([/North/u]);

		await sheet.getByRole('button', { name: 'Back to the list' }).click();
		await expect(sheet).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeVisible();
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
});

async function expectLocked(page: Page): Promise<void> {
	if (onPhone()) {
		await expect(page.getByText(/Depot\s*North/u)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Depot North' })).toHaveCount(0);
		return;
	}
	await page.getByRole('button', { name: 'Depot North' }).click();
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
	const held = await page.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await held.json()) as { records: { id: string; kind: string }[] };
	const view = records.find((rec) => rec.kind === 'view')?.id;
	const answer = await page.request.post('/api/publications', { data: { view } });
	expect(answer.ok(), 'publishing').toBe(true);
	const { token } = (await answer.json()) as { token: string };
	const { viewport, hasTouch, isMobile } = test.info().project.use;
	const other = await browser.newContext({ viewport, hasTouch, isMobile });
	const their = await other.newPage();
	watchErrors(their, pageErrors);
	await their.goto(new URL(`/v/${token}`, page.url()).href);
	await expect(lines(their).first()).toBeVisible();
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
		if (onPhone()) return;
		await expect(page.getByRole('button', { name: 'Depot North' })).toHaveAttribute(
			'title',
			'Remettre en colonne'
		);
	});
});
