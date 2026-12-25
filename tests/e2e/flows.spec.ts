import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	chartSettings,
	allTables,
	cell,
	columnMenu,
	expect,
	expectAsk,
	expectListed,
	expectView,
	expectViews,
	openSettings,
	newAccount,
	newView,
	openAsk,
	openTable,
	pick,
	redo,
	RETRY_RESET,
	script,
	seed,
	signIn,
	switchView,
	tableMenu,
	tablePath,
	test,
	toastButton,
	undo,
	viewSettings,
	newRowButton,
	nameTable,
	showRows,
	deleteTable,
	expectColumns,
	newRowFields,
	gridOnly,
	editCell,
	openAddField
} from './harness.ts';

const header = (page: Page, name: string): Locator =>
	page.getByRole('columnheader', { name, exact: true });

const onPhone = (): boolean => test.info().project.name === 'phone';

const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());

async function openField(page: Page, name: string): Promise<Locator> {
	await columnMenu(page, name, 'Edit field');
	return page.getByRole('dialog', { name: 'Field', exact: true });
}

function seedGym(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Date', type: 'date' },
				{
					name: 'Exercise',
					type: 'choice',
					choices: [
						{ name: 'Squat', color: null },
						{ name: 'Bench', color: null }
					]
				},
				{ name: 'Kg', type: 'number', step: 2.5 },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [date, exercise, kg, reps] = table.fieldIds;
		commit(
			insertRows(ws, table.id, [
				{ [date]: '2026-10-20', [exercise]: 'Bench', [kg]: 80, [reps]: 8 },
				{ [date]: '2026-10-22', [exercise]: 'Squat', [kg]: 100, [reps]: 5 }
			]).changes
		);
		const chart = createView(ws, table.id, { name: 'Volume', type: 'chart', config: {} });
		commit(chart.changes);
		const list = createView(ws, table.id, { name: 'Sets', type: 'list', config: {} });
		commit(list.changes);
		return {
			table: table.id,
			grid: table.viewIds[0],
			entry: table.viewIds[1],
			chart: chart.id,
			list: list.id,
			path: tablePath(table.id)
		};
	});
}

async function dropFile(page: Page, name: string, text: string): Promise<void> {
	const transfer = await page.evaluateHandle(
		({ name, text }) => {
			const data = new DataTransfer();
			data.items.add(new File([text], name, { type: 'text/csv' }));
			return data;
		},
		{ name, text }
	);
	await page.dispatchEvent('main', 'dragover', { dataTransfer: transfer });
	await page.dispatchEvent('main', 'drop', { dataTransfer: transfer });
}

async function pasteText(page: Page, text: string): Promise<void> {
	await page.evaluate((value) => {
		const data = new DataTransfer();
		data.setData('text/plain', value);
		const target = document.activeElement ?? document.body;
		target.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
		);
	}, text);
}

/** From an empty home: New table, then the name it asks for. */
async function nameFirstTable(page: Page, name: string): Promise<void> {
	await page.getByRole('main').getByRole('button', { name: 'New table' }).click();
	const title = page.getByRole('dialog').getByRole('textbox');
	await expect(title).toBeFocused();
	await title.fill(name);
	await title.press('Enter');
}

/** Pointer activations on the page from now on, the audit's count of taps and clicks. */
async function countTaps(page: Page): Promise<() => Promise<number>> {
	await page.evaluate(() => {
		const scope = window as unknown as { taps?: number };
		if (scope.taps === undefined) {
			window.addEventListener(
				'click',
				(event) => {
					if (event.detail > 0) scope.taps = (scope.taps ?? 0) + 1;
				},
				true
			);
		}
		scope.taps = 0;
	});
	return () => page.evaluate(() => (window as unknown as { taps: number }).taps);
}

test.describe('the first table', () => {
	test('naming it leads straight to its fields, and the first values type them', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app');
		await nameFirstTable(page, 'Weigh-ins');

		await expect(page.getByRole('heading', { name: 'Weigh-ins' })).toBeVisible();
		const field = page.getByRole('textbox', { name: 'Field name' });
		await expect(field).toBeFocused();
		await field.fill('Day');
		await field.press('Enter');
		await expect(field).toBeFocused();
		await field.fill('Kg');
		await field.press('Enter');
		await field.press('Escape');

		await expectColumns(page, ['Day', 'Kg']);
		await expect(page.getByText('This table is empty.')).toBeVisible();

		await newRowButton(page).click();
		const sheet = newRowFields(page);
		// A form asks for the name before it adds.
		if (test.info().project.name === 'phone') await sheet.getByLabel('Name').fill('Monday');
		await sheet.getByLabel('Day').fill('30/10/2026');
		await sheet.getByLabel('Kg', { exact: true }).fill('81,5');
		if (test.info().project.name === 'phone') {
			await newRowButton(page).click();
			await showRows(page);
		} else {
			await sheet.getByLabel('Kg', { exact: true }).press('Enter');
		}

		await expect(cell(page, '81.5')).toBeVisible();
		await expect(cell(page, 'Oct 30, 2026').or(cell(page, 'Oct 30'))).toBeVisible();
		await expect(page.getByText('This table is empty.')).toHaveCount(0);
	});

	test('a new table asks for its name before it exists', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		await page.getByRole('button', { name: 'New table' }).last().click();

		const dialog = page.getByRole('dialog', { name: 'New table' });
		await expect(dialog.getByRole('textbox')).toBeFocused();
		await expect(dialog.getByRole('button', { name: 'Create' })).toBeDisabled();
		await page.keyboard.press('Escape');
		await expect(page.getByText('No tables yet.')).toBeVisible();

		await page.getByRole('button', { name: 'New table' }).last().click();
		await expect(dialog.getByRole('textbox')).toBeFocused();
		await page.keyboard.type('Expenses');
		await page.keyboard.press('Enter');

		await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Field name' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expectListed(page, 'Expenses');

		await undo(page);
		await expect(page.getByText('This table no longer exists.')).toBeVisible();
		await page.getByRole('link', { name: 'See your tables' }).click();
		await expect(page.getByText('No tables yet.')).toBeVisible();
	});

	test('a type chosen on the spot sticks, and one that needs more opens the field sheet', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app');
		await nameFirstTable(page, 'Books');

		const field = page.getByRole('textbox', { name: 'Field name' });
		await field.fill('Code');
		await pick(page.getByRole('combobox', { name: 'Field type' }), 'Text');
		await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('dialog', { name: 'New field' })).toHaveCount(0);
		if (test.info().project.name !== 'phone') await expect(header(page, 'Code')).toBeVisible();

		await field.fill('Genre');
		await pick(page.getByRole('combobox', { name: 'Field type' }), 'Choice…');
		await field.press('Enter');
		const sheet = page.getByRole('dialog', { name: 'New field' });
		await expect(sheet.getByLabel('Name')).toHaveValue('Genre');
		await sheet.getByRole('textbox', { name: 'Add a choice' }).fill('Novel');
		await sheet.getByRole('textbox', { name: 'Add a choice' }).press('Enter');
		await sheet.getByRole('textbox', { name: 'Add a choice' }).press('Enter');
		await expectColumns(page, ['Code', 'Genre']);

		await newRowButton(page).click();
		const row = newRowFields(page);
		if (test.info().project.name === 'phone') await row.getByLabel('Name').fill('Dune');
		await row.getByLabel('Code').fill('0612');
		await row.getByRole('button', { name: 'Novel', exact: true }).click();
		if (test.info().project.name === 'phone') {
			await newRowButton(page).click();
			await showRows(page);
		} else {
			await row.getByRole('button', { name: 'Add', exact: true }).click();
		}
		await expect(cell(page, '0612')).toBeVisible();
		await expect(cell(page, 'Novel')).toBeVisible();
	});

	test('adding fields past the screen edge leaves the shell in place', async ({
		page,
		context,
		account
	}) => {
		gridOnly();
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();

		await page.getByRole('button', { name: 'Add a field' }).click();
		const field = page.getByRole('textbox', { name: 'Field name' });
		for (const name of ['RPE', 'Tempo', 'Rest', 'Mood', 'Sleep', 'Note']) {
			await field.fill(name);
			await field.press('Enter');
			await expect(header(page, name)).toBeVisible();
		}

		const box = await page.getByRole('dialog', { name: 'Add a field' }).boundingBox();
		const width = page.viewportSize()?.width ?? 0;
		expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
		expect(await page.evaluate(() => document.scrollingElement?.scrollWidth)).toBe(width);
		await expect(page.getByRole('button', { name: 'Add a field' })).toBeInViewport();

		const [first, added] = await Promise.all([
			header(page, 'Date').boundingBox(),
			header(page, 'Note').boundingBox()
		]);
		expect(added?.x).toBeGreaterThanOrEqual((first?.x ?? 0) + (first?.width ?? 0) - 1);
	});

	test('dropping a CSV on the empty home imports it in one more key', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();

		await dropFile(page, 'weigh-ins.csv', 'date,kg\n2026-10-30,81.5\n2026-10-31,81.2\n');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByText('2 columns, 2 rows')).toBeVisible();
		await page.keyboard.press('Enter');

		await expect(page.getByRole('heading', { name: 'weigh-ins' })).toBeVisible();
		await expect(cell(page, '81.2')).toBeVisible();
		await expect(page.getByRole('status')).toContainText('2 rows imported');
	});

	test('pasting cells on the empty home starts a table, a header or not', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();

		await pasteText(page, 'Squat\t100\nBench\t80');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByText('2 columns, 2 rows')).toBeVisible();
		await sheet.getByRole('button', { name: 'Import' }).click();

		await expect(cell(page, 'Squat')).toBeVisible();
		await expectColumns(page, ['Column 2']);
		await expect(cell(page, '100')).toBeVisible();
	});

	test('cells pasted on the empty home start a table', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		const empty =
			test.info().project.name === 'phone'
				? 'No tables yet.'
				: 'No tables yet. Drop a CSV here or paste cells.';
		await expect(page.getByText(empty, { exact: true })).toBeVisible();
		await pasteText(page, 'name\tkg\nSquat\t100');

		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByText('2 columns, 1 row', { exact: true })).toBeVisible();
	});

	test('a blank table takes pasted cells and drops its unused column', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app');
		await page.getByRole('button', { name: 'New table' }).last().click();
		await nameTable(page);
		await expect(page.getByText('This table is empty.')).toBeVisible();

		await pasteText(page, 'exercise\tkg\nSquat\t100');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByRole('combobox', { name: 'Into' })).not.toHaveValue('A new table');
		await sheet.getByRole('button', { name: 'Import' }).click();

		await expectColumns(page, ['exercise'], ['Name']);
		await expect(cell(page, 'Squat')).toBeVisible();
	});

	test('a blank table keeps the fields someone added when a file fills it', async ({
		page,
		account
	}) => {
		void account;
		await page.goto('/app');
		await nameFirstTable(page, 'Lifts');
		const field = page.getByRole('textbox', { name: 'Field name' });
		await field.fill('Day');
		await field.press('Enter');
		await field.press('Escape');
		await expectColumns(page, ['Day']);

		await dropFile(page, 'lifts.csv', 'exercise,kg\nSquat,100\n');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByRole('combobox', { name: 'Field for kg' })).toBeVisible();
		await expect(sheet.getByText('exercise', { exact: true })).toBeVisible();
		await expect(sheet.getByText('Squat', { exact: true })).toBeVisible();
		await page.keyboard.press('Enter');

		await expect(cell(page, 'Squat')).toBeVisible();
		await expectColumns(page, ['Day'], ['Name']);
	});
});

test.describe('opening where you left off', () => {
	test('a cold open stays home, and a table left on a chart opens on its rows', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { table, chart } = await seedGym(context.request);
		await page.goto('/app');
		await expect(page.getByRole('heading', { name: 'Tables' })).toBeVisible();

		await page.goto(tablePath(table, chart));
		await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();

		await page.goto('/app');
		await expect(page).toHaveURL(/\/app$/u);
		await page.locator('main').getByRole('link', { name: /Lifts/u }).click();
		await expectView(page, onPhone() ? 'Entry' : 'Grid');
	});

	test('on a phone, a cold open logs a set in four taps at most', async ({
		page,
		context,
		account
	}) => {
		test.skip(!onPhone(), 'the audit counts this job on a phone');
		void account;
		const { table, entry, grid } = await seedGym(context.request);
		const add = page.getByRole('button', { name: 'Add', exact: true });
		await page.goto(tablePath(table, entry));
		await page.getByRole('button', { name: 'Kg plus' }).click();
		await add.click();
		await expect(page.getByText('3 rows')).toBeVisible();

		await page.goto(tablePath(table, grid));
		await expect(cell(page, 'Squat').first()).toBeVisible();

		await page.goto('/app');
		const taps = await countTaps(page);
		await page.locator('main').getByRole('link', { name: /Lifts/u }).click();
		await expect(add).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`${tablePath('Lifts', 'Entry')}$`, 'u'));

		await page.getByRole('button', { name: 'Bench', exact: true }).click();
		await page.getByRole('button', { name: 'Kg plus' }).click();
		await add.click();

		await expect(page.getByText('4 rows')).toBeVisible();
		expect(await taps()).toBeLessThanOrEqual(4);
		await expect(page.getByRole('listitem').first()).toContainText('82.5');
	});
});

test.describe('adding and correcting rows', () => {
	test('every view adds a row in one tap, with the date on today', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { table, grid, list, chart } = await seedGym(context.request);
		const sheet = page.getByRole('dialog', { name: 'New row' });
		const today = new Date().toLocaleDateString('en-US', {
			timeZone: 'UTC',
			month: 'short',
			day: 'numeric'
		});
		const phone = test.info().project.name === 'phone';

		const header = page.getByRole('button', { name: 'Add', exact: true });
		for (const [view, button] of [
			[grid, newRowButton(page)],
			[list, header],
			[chart, header]
		] as const) {
			await page.goto(tablePath(table, view));
			const taps = await countTaps(page);
			await button.click();
			if (phone) {
				const form = page.getByRole('group', { name: 'New row', exact: true });
				await expect(form.getByRole('button', { name: 'Date: Today' })).toBeVisible();
				expect(await taps()).toBe(1);
				continue;
			}
			const date = sheet.getByLabel('Date', { exact: true });
			await expect(date).toHaveValue(today);
			expect(await taps()).toBe(1);
			await page.keyboard.press('Escape');
			await expect(sheet).toHaveCount(0);
		}
	});

	test('an empty list and an empty chart offer a row', async ({ page, context, account }) => {
		void account;
		const { table, list, chart } = await seed(context.request, (ws, commit) => {
			const base = createBase(ws, 'Tables');
			commit(base.changes);
			const made = createTable(ws, base.id, 'Weight', [{ name: 'Kg', type: 'number' }], () =>
				defaultViews(names.en)
			);
			commit(made.changes);
			const listView = createView(ws, made.id, { name: 'Sets', type: 'list', config: {} });
			commit(listView.changes);
			const chartView = createView(ws, made.id, { name: 'Trend', type: 'chart', config: {} });
			commit(chartView.changes);
			return { table: made.id, list: listView.id, chart: chartView.id };
		});

		for (const view of [list, chart]) {
			await page.goto(tablePath(table, view));
			await page.getByRole('main').getByRole('button', { name: 'New row' }).click();
			await expect(page.getByRole('dialog', { name: 'New row' })).toBeVisible();
			await page.keyboard.press('Escape');
		}
	});

	test('a recent row in Entry opens for correction', async ({ page, context, account }) => {
		void account;
		const { table, entry } = await seedGym(context.request);
		await page.goto(tablePath(table, entry));

		const latest = page.getByRole('listitem').getByRole('button').first();
		await latest.click();
		const kg = page.getByRole('textbox', { name: 'Kg' });
		await expect(kg).toHaveValue('100');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await kg.fill('105');
		await kg.press('Enter');

		await expect(latest).toContainText('105');
	});

	test('Entry hints the last numbers, and its log keeps the earlier day', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { table, entry } = await seedGym(context.request);
		await page.goto(tablePath(table, entry));
		const kg = page.getByRole('textbox', { name: 'Kg' });

		await page.getByRole('button', { name: 'Squat', exact: true }).click();
		await expect(kg).toHaveAttribute('placeholder', '100');
		await expect(kg).toHaveValue('');
		await page.getByRole('button', { name: 'Kg plus' }).click();
		await expect(kg).toHaveValue('102.5');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByText('3 rows')).toBeVisible();

		const log = page.getByRole('listitem');
		await expect(log).toHaveCount(3);
		await expect(log.first()).toContainText('Today');
		await expect(log.first()).toContainText('102.5');
		await expect(log.nth(1)).toContainText('Oct 22');
		await expect(log.nth(1)).toContainText('100');
	});
});

test.describe('fields and views', () => {
	test('a field changes type: values convert, the sheet warns, undo restores', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seed(context.request, (ws, commit) => {
			const base = createBase(ws, 'Tables');
			commit(base.changes);
			const table = createTable(ws, base.id, 'Notes', [{ name: 'Value', type: 'text' }], () =>
				defaultViews(names.en)
			);
			commit(table.changes);
			commit(
				insertRows(ws, table.id, [{ [table.fieldIds[0]]: '12' }, { [table.fieldIds[0]]: 'plenty' }])
					.changes
			);
			return { path: tablePath(table.id) };
		});
		await page.goto(path);
		await openField(page, 'Value');

		const sheet = page.getByRole('dialog');
		await pick(sheet.getByRole('combobox', { name: 'Type' }), 'Number');
		await expect(page.getByRole('status')).toContainText('Value retyped, 1 value cleared');
		await sheet.getByRole('button', { name: 'Close' }).click();

		await expect(cell(page, '12')).toBeVisible();
		await expect(cell(page, 'plenty')).toHaveCount(0);

		await undo(page);
		await expect(cell(page, 'plenty')).toBeVisible();
	});

	test('fields and views move, and each move undoes', async ({ page, context, account }) => {
		void account;
		const { table, list } = await seedGym(context.request);
		await page.goto(tablePath(table));

		const names = async (): Promise<string[]> => {
			if (!onPhone()) {
				return page
					.locator('thead th button')
					.evaluateAll((items) =>
						items.map((item) => item.textContent?.trim() ?? '').filter((name) => name !== '')
					);
			}
			await viewSettings(page);
			const shown = page.getByRole('group', { name: 'Fields shown' }).locator('label');
			const texts = await shown.allInnerTexts();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('dialog')).toHaveCount(0);
			return texts.map((text) => text.trim()).filter(Boolean);
		};
		await expect.poll(names).toEqual(['Date', 'Exercise', 'Kg', 'Reps']);

		await openField(page, 'Kg');
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('button', { name: 'Move left' }).click();
		await sheet.getByRole('button', { name: 'Close' }).click();
		await expect.poll(names).toEqual(['Date', 'Kg', 'Exercise', 'Reps']);
		await undo(page);
		await expect.poll(names).toEqual(['Date', 'Exercise', 'Kg', 'Reps']);

		if (onPhone()) return;
		await page.goto(tablePath(table, list));
		await expectViews(page, ['Grid', 'Entry', 'Volume', 'Sets']);
		await viewSettings(page);
		const display = page.getByRole('dialog', { name: 'Display' });
		await display.getByRole('button', { name: 'More' }).click();
		await display.getByRole('button', { name: 'Move up' }).click();
		await page.keyboard.press('Escape');
		await expectViews(page, ['Grid', 'Entry', 'Sets', 'Volume']);
		await undo(page);
		await expectViews(page, ['Grid', 'Entry', 'Volume', 'Sets']);
	});

	test('sort is set and removed from the column', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);

		await openField(page, 'Kg');
		await expect(page.getByRole('dialog').getByRole('button', { name: /^Sort/u })).toHaveCount(0);
		await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

		const firstRow = page.locator('tbody tr, [data-row]').first();
		// A head's arrow, or on a phone the list's sort button held down.
		const marked = async (name: string, sorted: boolean): Promise<void> => {
			if (!onPhone()) {
				await expect(header(page, name).locator('svg')).toHaveCount(sorted ? 1 : 0);
				return;
			}
			await expect(page.getByRole('button', { name: 'Sort', exact: true })).toHaveAttribute(
				'aria-pressed',
				String(sorted)
			);
		};
		await columnMenu(page, 'Kg', 'Sort descending');
		await expect(firstRow).toContainText('100');
		await marked('Kg', true);

		await undo(page);
		await marked('Kg', false);
		await redo(page);
		await marked('Kg', true);

		await columnMenu(page, 'Exercise', 'Add to sort');
		await columnMenu(page, 'Kg', 'Clear sort');
		if (!onPhone()) await marked('Kg', false);
		await expect(firstRow).toContainText('Bench');
		await columnMenu(page, 'Exercise', 'Clear sort');
		await marked('Exercise', false);
	});

	test('a view changes type and keeps its place', async ({ page, context, account }) => {
		void account;
		const { table, list } = await seedGym(context.request);
		await page.goto(tablePath(table, list));
		await viewSettings(page);

		const sheet = page.getByRole('dialog', { name: 'Display' });
		await sheet.getByRole('button', { name: 'More' }).click();
		await sheet.getByRole('button', { name: 'Chart', exact: true }).click();
		await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();
		await page.keyboard.press('Escape');

		await expect(page).toHaveURL(new RegExp(`${tablePath('Lifts', 'Sets')}$`, 'u'));
		await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();
		await undo(page);
		await expect(page.getByRole('img', { name: /per Date/u })).toHaveCount(0);
	});

	test('Display shows what the screen does when nothing was set', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { table, list, chart } = await seedGym(context.request);
		const open = async (): Promise<Locator> => {
			await viewSettings(page);
			return page.getByRole('dialog', { name: 'Display' });
		};

		await page.goto(tablePath(table, list));
		let sheet = await open();
		await expect(sheet.getByRole('combobox', { name: 'Group by' })).toHaveValue('Automatic (Date)');
		await expect(sheet.getByRole('checkbox', { name: 'Kg' })).toBeChecked();
		await expect(sheet.getByRole('checkbox', { name: 'Reps' })).toBeChecked();
		await expect(sheet.getByRole('checkbox', { name: 'Date' })).not.toBeChecked();

		await pick(sheet.getByRole('combobox', { name: 'Group by' }), 'Nothing');
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);

		await page.goto(tablePath(table, chart));
		await chartSettings(page);
		await expect(page.getByRole('button', { name: 'Horizontal axis: Date' })).toBeVisible();
	});

	test('the header names the filter and clears it', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, 'Bench')).toBeVisible();

		if (test.info().project.name === 'phone') {
			await viewSettings(page);
			await page.getByRole('button', { name: 'Options for Exercise' }).click();
		} else {
			await page.getByRole('columnheader', { name: 'Exercise' }).getByRole('button').click();
		}
		await page.getByRole('textbox', { name: 'Filter Exercise' }).fill('squ');
		await page.keyboard.press('Enter');
		await expect(cell(page, 'Bench')).toHaveCount(0);

		await expect(
			page.getByRole('button', { name: 'Filter (1): Exercise contains "squ", 1 of 2' })
		).toBeVisible();
		await page.getByRole('button', { name: 'Clear filter' }).click();
		await expect(cell(page, 'Bench')).toBeVisible();
	});

	test('a new view with no name gets one of its own', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await newView(page, 'Grid');

		await expectView(page, 'Grid 2');
	});

	test('Enter submits every sheet', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		const dialog = page.getByRole('dialog');

		await newRowButton(page).click();
		await newRowFields(page).getByLabel('Reps', { exact: true }).fill('9');
		await newRowFields(page).getByLabel('Reps', { exact: true }).press('Enter');
		await expect(dialog).toHaveCount(0);
		await showRows(page);
		await expect(cell(page, '9')).toBeVisible();

		await openField(page, 'Reps');
		await dialog.getByLabel('Name').fill('Repetitions');
		await dialog.getByLabel('Name').press('Enter');
		await expect(dialog).toHaveCount(0);
		await expectColumns(page, ['Repetitions']);

		await viewSettings(page);
		const settings = page.getByRole('dialog', { name: 'Display' });
		await settings.getByLabel('Name').fill('Sheet');
		await settings.getByLabel('Name').press('Enter');
		await expect(dialog).toHaveCount(0);
		await expectView(page, 'Sheet');

		// A phone's rows are a page under the table's own.
		if (onPhone()) await page.getByRole('banner').getByRole('link', { name: 'Lifts' }).click();
		await allTables(page).click();
		await openSettings(page);
		await page.getByRole('button', { name: 'New space' }).click();
		await dialog.getByRole('textbox').fill('Money');
		await dialog.getByRole('textbox').press('Enter');
		await expect(dialog).toHaveCount(0);
		await expect(page.getByRole('status')).toContainText('New space "Money"');
	});
});

test.describe('importing', () => {
	test('a file picked to import or to show Ask is read without breaking the page', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(page.getByText('2 rows')).toBeVisible();
		const pickFile = async (button: Locator): Promise<void> => {
			const chooser = page.waitForEvent('filechooser');
			await button.click();
			await (
				await chooser
			).setFiles({
				name: 'more.csv',
				mimeType: 'text/csv',
				buffer: Buffer.from('date,kg\n2026-10-25,140\n')
			});
		};

		await tableMenu(page, 'Import into this table');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await pickFile(sheet.getByRole('button', { name: 'Choose a file' }));
		await expect(sheet.getByText('2 columns, 1 row')).toBeVisible();
		await sheet.getByRole('button', { name: 'Import' }).click();
		await expect(page.getByText('3 rows')).toBeVisible();

		await openAsk(page);
		const panel = page.locator('aside[aria-label="Ask"]');
		await pickFile(panel.getByRole('button', { name: 'Attach files' }));
		await expect(panel.getByRole('list', { name: 'Attached files' })).toContainText('more.csv');
	});

	test('a CSV appends to a table through a column mapping, in one undo step', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(page.getByText('2 rows')).toBeVisible();

		await tableMenu(page, 'Import into this table');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		const chooser = page.waitForEvent('filechooser');
		await sheet.getByRole('button', { name: 'Choose a file' }).click();
		await (
			await chooser
		).setFiles({
			name: 'more.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from(
				'date,EXERCISE,weight,reps,place\n2026-10-25,Deadlift,140,3,Gym A\n2026-10-26,Squat,105,lots,Gym B\n'
			)
		});

		await expect(sheet.getByText('5 columns, 2 rows')).toBeVisible();
		const target = (name: string): Locator =>
			sheet.getByRole('combobox', { name: `Field for ${name}` });
		await expect(target('date')).toHaveValue('Date');
		await expect(target('EXERCISE')).toHaveValue('Exercise');
		await expect(target('reps')).toHaveValue('Reps');
		await expect(target('place')).toHaveValue('New field');
		await expect(target('weight')).toHaveValue('New field');
		await pick(target('weight'), 'Kg');
		await pick(target('place'), 'Skip');
		await sheet.getByRole('button', { name: 'Import' }).click();

		await expect(page.getByText('4 rows')).toBeVisible();
		await expect(page.getByRole('status')).toContainText('1 value left empty');
		await expect(cell(page, 'Deadlift')).toBeVisible();
		await expect(cell(page, '140')).toBeVisible();
		await expect(header(page, 'weight')).toHaveCount(0);
		await expect(header(page, 'place')).toHaveCount(0);

		await undo(page);
		await expect(page.getByText('2 rows', { exact: true })).toBeVisible();
		await expect(cell(page, 'Deadlift')).toHaveCount(0);
		await redo(page);
		await expect(page.getByText('4 rows')).toBeVisible();
		await expect(cell(page, 'Deadlift')).toBeVisible();
	});

	test('a file dropped on a table goes into that table, or a new one', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(page.getByText('2 rows')).toBeVisible();

		await dropFile(page, 'rows.csv', 'Reps\n7\n');
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByRole('combobox', { name: 'Field for Reps' })).toHaveValue('Reps');

		await pick(sheet.getByRole('combobox', { name: 'Into' }), 'A new table');
		await expect(sheet.getByRole('textbox', { name: 'Table name' })).toHaveValue('rows');
		await sheet.getByRole('button', { name: 'Import' }).click();
		await expect(page.getByRole('heading', { name: 'rows' })).toBeVisible();
	});

	test('an import that creates the base is one undo step', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();

		await dropFile(page, 'weigh-ins.csv', 'date,kg\n2026-10-30,81.5\n');
		await page
			.getByRole('dialog', { name: 'Import' })
			.getByRole('button', { name: 'Import' })
			.click();
		await expect(page.getByRole('heading', { name: 'weigh-ins' })).toBeVisible();

		await undo(page);
		await undo(page);
		await expect(page.getByText('Nothing to undo')).toBeVisible();
		await allTables(page).click();
		await expect(page.getByText('No tables yet.')).toBeVisible();
		await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
	});

	async function exportTo(page: Page, file: string): Promise<void> {
		await page.goto('/app/settings');
		await expectListed(page, 'Lifts');
		const downloading = page.waitForEvent('download');
		await page.getByRole('button', { name: 'Export', exact: true }).click();
		await (await downloading).saveAs(file);
	}

	test('a JSON export comes back on a device holding nothing', async ({
		page,
		context,
		account,
		browser
	}, info) => {
		void account;
		await seedGym(context.request);
		const file = info.outputPath('export.json');
		await exportTo(page, file);

		const device = await browser.newContext({
			baseURL: info.project.use.baseURL,
			viewport: info.project.use.viewport,
			locale: 'en-US'
		});
		await signIn(device, newAccount());
		const other = await device.newPage();
		await other.goto('/app/settings');
		await other.getByRole('button', { name: 'Import' }).click();
		const sheet = other.getByRole('dialog', { name: 'Import' });

		await sheet.getByLabel('File to import').setInputFiles({
			name: 'other.json',
			mimeType: 'application/json',
			buffer: Buffer.from('{"format":"other"}')
		});
		await expect(sheet.getByRole('alert')).toHaveText('This file isn’t a Torsel export.');

		await sheet.getByLabel('File to import').setInputFiles(file);
		await expect(sheet.getByText('This export holds 1 table, 2 rows.')).toBeVisible();
		await sheet.getByRole('button', { name: 'Restore' }).click();

		await openTable(other, 'Lifts');
		await showRows(other);
		await expect(other.getByText('2 rows')).toBeVisible();
		await expect(cell(other, 'Squat')).toBeVisible();
		await device.close();
	});

	test('a deleted table returns from its JSON export, and undo removes it again', async ({
		page,
		context,
		account
	}, info) => {
		void account;
		const { path } = await seedGym(context.request);
		const file = info.outputPath('export.json');
		await exportTo(page, file);

		await page.goto(path);
		await deleteTable(page);
		await expect(page).toHaveURL(/\/app$/u);
		await expectListed(page, 'Lifts', 0);

		await page.getByRole('button', { name: 'Import', exact: true }).click();
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await sheet.getByLabel('File to import').setInputFiles(file);
		await expect(sheet.getByText('This export holds 1 table, 2 rows.')).toBeVisible();
		await page.keyboard.press('Enter');
		await expectListed(page, 'Lifts');

		await undo(page);
		await expectListed(page, 'Lifts', 0);
	});

	test('the kilorep export makes a table you can log into', async ({ page, account }) => {
		void account;
		const rows = kilorepExport();
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();

		await dropFile(page, 'kilorep-sets-2026-10-31.csv', rows.csv);
		const sheet = page.getByRole('dialog', { name: 'Import' });
		await expect(sheet.getByText(`14 columns, ${rows.count} rows`)).toBeVisible();
		const type = (name: string): Locator =>
			sheet.getByRole('combobox', { name: `Type of ${name}` });
		await expect(type('date')).toHaveValue('Date');
		await expect(type('workout')).toHaveValue('Choice');
		await expect(type('exercise')).toHaveValue('Choice');
		await expect(type('weight_kg')).toHaveValue('Number');
		await expect(type('reps')).toHaveValue('Number');
		await expect(type('rpe')).toHaveValue('Number');
		await expect(type('completed')).toHaveValue('Checkbox');
		await expect(type('note')).toHaveValue('Text');
		await page.keyboard.press('Enter');

		await expect(page.getByRole('heading', { name: 'kilorep-sets-2026-10-31' })).toBeVisible();
		await expect(page.getByText(`${rows.count} rows`, { exact: true })).toBeVisible();

		if (!onPhone()) {
			await expect(page.getByRole('button', { name: /^load_mode/u })).toBeVisible();
			await expectColumns(page, [], ['load_mode']);
			await page.getByRole('button', { name: 'All columns' }).click();
		}
		await expectColumns(page, ['load_mode']);

		await switchView(page, 'Entry');
		const plan = page.getByRole('group', { name: 'Last time' });
		const lines = plan.getByRole('button', { name: /^(Logged )?\d/u });
		await expect(page.getByRole('button', { name: 'Push A', exact: true })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(plan.getByRole('button', { pressed: true })).toContainText('60');
		const logSet = page.getByRole('button', { name: 'Add', exact: true });
		await expect(logSet).toBeInViewport();
		await expect(page.getByRole('button', { name: 'weight_kg plus' })).toBeInViewport();
		await expect(page.getByRole('button', { name: 'reps plus' })).toBeInViewport();
		await expect(page.getByText('load_mode')).toHaveCount(0);
		await expect(page.getByRole('textbox', { name: 'grip' })).toHaveCount(0);
		await expect(lines.filter({ hasText: /^Logged/u })).toHaveCount(0);
		await logSet.click();
		await expect(page.getByText(`${rows.count + 1} rows`, { exact: true })).toBeVisible();
		await expect(plan.getByRole('button', { name: /^Logged/u })).toHaveCount(1);
	});
});

test.describe('the audit’s core jobs, at or below their old count, two dearer on a phone', () => {
	test('create a table: was 3', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();
		const taps = await countTaps(page);

		await page.getByRole('button', { name: 'New table' }).last().click();
		await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
		expect(await taps()).toBeLessThanOrEqual(3);
		expect(await taps()).toBe(1);
	});

	test('add a row: was 2 on the grid and in Entry', async ({ page, context, account }) => {
		void account;
		const { table, entry } = await seedGym(context.request);
		await page.goto(tablePath(table));
		await expect(page.getByText('2 rows')).toBeVisible();
		let taps = await countTaps(page);

		await newRowButton(page).click();
		// A phone's Add opens the form, which takes a value before it adds.
		if (onPhone()) {
			// The form's last box is the one whose Enter adds.
			const reps = newRowFields(page).getByLabel('Reps', { exact: true });
			await reps.click();
			await reps.fill('6');
			await reps.press('Enter');
		} else await page.keyboard.press('Enter');
		if (!onPhone()) await expect(page.getByText('3 rows')).toBeVisible();
		expect(await taps()).toBe(onPhone() ? 2 : 1);
		await showRows(page);
		await expect(page.getByText('3 rows')).toBeVisible();

		await page.goto(tablePath(table, entry));
		await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
		taps = await countTaps(page);
		await page.getByRole('button', { name: 'Kg plus' }).click();
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByText('4 rows')).toBeVisible();
		expect(await taps()).toBe(2);
	});

	test('edit a cell: was 2 for text and 3 for a choice', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();
		const taps = await countTaps(page);

		await editCell(page, '100', '110');
		expect(await taps()).toBeLessThanOrEqual(2);
	});

	test('edit a cell: was 3 for a choice and 1 for a checkbox', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seed(context.request, (ws, commit) => {
			const base = createBase(ws, 'Tables');
			commit(base.changes);
			const table = createTable(
				ws,
				base.id,
				'Lifts',
				[
					{ name: 'Exercise', type: 'text' },
					{
						name: 'Style',
						type: 'choice',
						choices: [
							{ name: 'Strict', color: null },
							{ name: 'Tempo', color: null }
						]
					},
					{ name: 'Done', type: 'check' }
				],
				() => defaultViews(names.en)
			);
			commit(table.changes);
			commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
			return { path: tablePath(table.id) };
		});
		await page.goto(path);
		await expect(cell(page, 'Squat')).toBeVisible();
		const line = page.locator('[data-row]').filter({ hasText: 'Squat' });
		const row = page.getByRole('row').filter({ hasText: 'Squat' });

		let taps = await countTaps(page);
		if (onPhone()) {
			await line.getByRole('button').tap();
			const sheet = page.getByRole('dialog');
			await sheet.getByRole('button', { name: 'Tempo', exact: true }).tap();
			await sheet.getByRole('button', { name: 'Close' }).tap();
			await expect(sheet).toHaveCount(0);
		} else {
			await press(row.getByRole('gridcell').nth(1));
			await page
				.getByRole('listbox', { name: 'Style' })
				.getByRole('option', { name: 'Tempo' })
				.click();
		}
		await expect(cell(page, 'Tempo')).toBeVisible();
		expect(await taps()).toBeLessThanOrEqual(3);

		taps = await countTaps(page);
		if (onPhone()) {
			await line.getByRole('checkbox', { name: 'Done' }).tap();
			await expect(line.getByRole('checkbox', { name: 'Done' })).toBeChecked();
		} else {
			await press(row.getByRole('gridcell').nth(2));
			await expect(row.getByRole('img', { name: 'Yes' })).toBeVisible();
		}
		expect(await taps()).toBe(1);
	});

	test('add a field: was 3, and 5 with a type', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();
		const taps = await countTaps(page);

		await openAddField(page);
		await page.getByRole('textbox', { name: 'Field name' }).fill('RPE');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('status')).toContainText('RPE');
		// A phone's add is in the table's menu, one tap before it.
		expect(await taps()).toBe(onPhone() ? 2 : 1);

		await page.getByRole('textbox', { name: 'Field name' }).fill('Done');
		await pick(page.getByRole('combobox', { name: 'Field type' }), 'Checkbox');
		await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('status')).toContainText('Done');
		expect(await taps()).toBeLessThanOrEqual(5);
		await page.keyboard.press('Escape');
		await expectColumns(page, ['RPE', 'Done']);
	});

	test('switch view: was 1, two on a phone where the views are a menu', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();
		const taps = await countTaps(page);

		await switchView(page, 'Entry');
		await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
		expect(await taps()).toBe(2);
	});

	test('create a chart: was 3', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();
		const taps = await countTaps(page);

		await newView(page, 'Chart');
		await expect(page).toHaveURL(/\/chart$/u);
		expect(await taps()).toBeLessThanOrEqual(3);
	});

	test('import a CSV: was 5', async ({ page, account }) => {
		void account;
		await page.goto('/app');
		await expect(page.getByText('No tables yet.')).toBeVisible();
		const taps = await countTaps(page);

		await page.getByRole('button', { name: 'Import', exact: true }).click();
		await page.getByLabel('File to import').setInputFiles({
			name: 'weigh-ins.csv',
			mimeType: 'text/csv',
			buffer: Buffer.from('date,kg\n2026-10-30,81.5\n')
		});
		await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'weigh-ins' })).toBeVisible();
		expect(await taps()).toBeLessThanOrEqual(5);
	});

	test('ask the assistant: was 2, three on a phone where Ask sits in the table sheet', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		const key = await script(context.request, [{ blocks: [{ type: 'text', text: 'Two sets.' }] }]);
		await page.goto(path);
		await expectAsk(page, true);
		const taps = await countTaps(page);

		await openAsk(page);
		await page.getByPlaceholder('Ask about your tables').fill(`${key} how many sets`);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByTestId('thread').getByText('Two sets.')).toBeVisible();
		expect(await taps()).toBeLessThanOrEqual(onPhone() ? 3 : 2);
	});

	test('undo: one tap in the toast on a phone, Ctrl+Z on a desktop', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await editCell(page, '100', '110');
		await page.waitForTimeout(100);
		const taps = await countTaps(page);

		if (onPhone()) {
			await toastButton(page, 'Undo').click();
		} else {
			await undo(page);
		}
		await expect(cell(page, '100')).toBeVisible();
		expect(await taps()).toBe(onPhone() ? 1 : 0);
	});
});

test.describe('a boot the server does not answer', () => {
	test('asks again without any online event, then syncs what was changed', async ({
		page,
		context,
		account
	}) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expect(cell(page, '100')).toBeVisible();

		await page.route('**/api/auth/session', (route) => route.abort('internetdisconnected'));
		await page.route('**/api/sync', (route) => route.abort('internetdisconnected'));
		await page.reload();
		await expect(cell(page, '100')).toBeVisible();
		await expectAsk(page, false);

		await editCell(page, '100', '123.5');
		await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toHaveText(
			'Offline, 1 to send'
		);

		await page.unroute('**/api/auth/session');
		await page.unroute('**/api/sync');
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

		await expect(page.getByRole('status')).toHaveCount(0);
		await expectAsk(page, true);
		await expect
			.poll(async () => {
				const response = await context.request.post('/api/sync', {
					...RETRY_RESET,
					data: { watermark: 0, push: [] }
				});
				return JSON.stringify(await response.json());
			})
			.toContain('123.5');
	});

	test('recovers from a server error the same way', async ({ page, context, account }) => {
		void account;
		const { path } = await seedGym(context.request);
		await page.goto(path);
		await expectAsk(page, true);

		await page.route('**/api/auth/session', (route) => route.fulfill({ status: 400, json: {} }));
		await page.reload();
		await expect(page.getByRole('status')).toContainText('Sync failed');

		await page.unroute('**/api/auth/session');
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		await expect(page.getByRole('status')).toHaveCount(0);
		await expectAsk(page, true);
	});

	test('with no account the app runs, reopens and stays quiet about the server', async ({
		page
	}) => {
		await page.route('**/api/auth/session', (route) => route.abort('internetdisconnected'));
		await page.goto('/app');
		await nameFirstTable(page, 'Weigh-ins');
		await expect(page.getByRole('heading', { name: 'Weigh-ins', exact: true })).toBeVisible();
		await expect(page.getByRole('status')).toHaveCount(0);

		await page.goto('/app');
		await page
			.locator('main')
			.getByRole('link', { name: /Weigh-ins/u })
			.click();
		await expect(page.getByRole('heading', { name: 'Weigh-ins', exact: true })).toBeVisible();
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect(page.getByRole('status')).toHaveCount(0);
		await undo(page);
		await expect(page.getByRole('heading', { name: 'Weigh-ins', exact: true })).toHaveCount(0);
		await undo(page);
		await expect(page.getByText('This table no longer exists.')).toBeVisible();
	});
});

function kilorepExport(): { csv: string; count: number } {
	const header =
		'date,workout,exercise,set,type,weight_kg,load_mode,reps,rpe,grip,arms,completed,load_kg,note';
	const days = ['2026-10-28', '2026-10-26', '2026-10-24', '2026-10-21', '2026-10-19'];
	const lifts = ['Bench Press', 'Row', 'Squat', 'Lateral Raise', 'Dip'];
	const lines = days.flatMap((day, d) =>
		lifts.flatMap((lift, l) =>
			[1, 2, 3, 4].map((set) =>
				[
					day,
					d % 2 === 0 ? 'Push A' : 'Pull A',
					lift,
					set,
					'normal',
					60 + l * 10 - d * 2.5,
					'total',
					8 + (set % 3),
					set === 4 ? '8.5' : '',
					'',
					'both',
					'true',
					'',
					set === 1 && l === 0 ? `"seat ${d + 3}, low"` : ''
				].join(',')
			)
		)
	);
	return { csv: `${[header, ...lines].join('\r\n')}\r\n`, count: lines.length };
}
