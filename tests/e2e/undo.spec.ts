import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows
} from '../../src/lib/core/actions.ts';
import type { Rec } from '../../src/lib/core/model.ts';
import {
	askAddsDeadlift,
	askPanel,
	cell,
	columnMenu,
	editCell,
	expect,
	expectView,
	expectViewListed,
	menuItem,
	newRowButton,
	newView,
	openAsk,
	openSettings,
	redo,
	RETRY_RESET,
	script,
	seed,
	switchView,
	tablePath,
	test,
	toastButton,
	undo,
	viewSettings,
	writtenElsewhere,
	deleteTable
} from './harness.ts';

function seedLifts(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const lifts = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(lifts.changes);
		commit(
			insertRows(ws, lifts.id, [{ [lifts.fieldIds[0]]: 'Squat', [lifts.fieldIds[1]]: 100 }]).changes
		);
		commit(createView(ws, lifts.id, { name: 'Sessions', type: 'list', config: {} }).changes);
		const other = createBase(ws, 'Money');
		commit(other.changes);
		commit(
			createTable(ws, other.id, 'Expenses', [{ name: 'Amount', type: 'number' }], () =>
				defaultViews(names.en)
			).changes
		);
		return tablePath(lifts.id);
	});
}

/** Undo puts `before` back and redo brings `after` back, from the keyboard. */
async function undoAndRedo(page: Page, before: Locator, after: Locator): Promise<void> {
	await expect(after).toBeVisible();
	await undo(page);
	await expect(before).toBeVisible();
	await expect(after).toHaveCount(0);
	await redo(page);
	await expect(after).toBeVisible();
	await expect(before).toHaveCount(0);
}

/** The same through the toasts both viewports share: Undo in the change's, Redo in the undo's. */
async function undoAndRedoInToast(page: Page, before: Locator, after: Locator): Promise<void> {
	await expect(after).toBeVisible();
	await toastButton(page, 'Undo').click();
	await expect(before).toBeVisible();
	await expect(after).toHaveCount(0);
	await toastButton(page, 'Redo').click();
	await expect(after).toBeVisible();
	await expect(before).toHaveCount(0);
}

async function openField(page: Page, name: string): Promise<Locator> {
	await columnMenu(page, name, 'Edit field');
	return page.getByRole('dialog', { name: 'Field', exact: true });
}

test.beforeEach(async ({ page, context, account }) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
});

test('a cell edit', async ({ page }) => {
	await page.getByRole('gridcell', { name: 'Squat' }).dblclick();
	const editor = page.getByRole('gridcell').getByRole('textbox');
	await editor.fill('Bench');
	await editor.press('Enter');
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();
	if (test.info().project.name === 'desktop') {
		await expect(
			toastButton(page, 'Undo'),
			'with Ctrl+Z at hand, a cell commit is quiet'
		).toHaveCount(0);
	}
	await undoAndRedo(
		page,
		page.getByRole('gridcell', { name: 'Squat' }),
		page.getByRole('gridcell', { name: 'Bench' })
	);
});

test('a row edited in its sheet, and a new row', async ({ page }) => {
	await page.getByRole('button', { name: 'Open row' }).first().click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Kg', { exact: true }).fill('120');
	await sheet.getByLabel('Kg', { exact: true }).press('Enter');
	await undoAndRedoInToast(
		page,
		page.getByRole('gridcell', { name: '100' }),
		page.getByRole('gridcell', { name: '120' })
	);

	await newRowButton(page).click();
	await sheet.getByLabel('Exercise').fill('Deadlift');
	await sheet.getByRole('button', { name: 'Add', exact: true }).click();
	const added = page.getByRole('gridcell', { name: 'Deadlift' });
	await expect(added).toBeVisible();
	await toastButton(page, 'Undo').click();
	await expect(added).toHaveCount(0);
	await toastButton(page, 'Redo').click();
	await expect(added).toBeVisible();
});

test('a sheet opened after a change hides its toast, and keeps the toasts it raises', async ({
	page
}) => {
	await columnMenu(page, 'Kg', 'Sort descending');
	await expect(page.getByRole('status')).toContainText('Sort changed');
	await page.waitForTimeout(1200);
	await page.getByRole('button', { name: 'Open row' }).first().click();
	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);

	await sheet.getByLabel('Kg', { exact: true }).fill('120');
	await sheet.getByLabel('Kg', { exact: true }).press('Enter');
	await expect(toastButton(page, 'Undo')).toBeVisible();
});

test('a deleted row, with no question asked', async ({ page }) => {
	await page.getByRole('button', { name: 'Open row' }).first().click();
	await page.getByRole('dialog').getByRole('button', { name: 'More' }).click();
	await page.getByRole('menuitem', { name: 'Delete row' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	await toastButton(page, 'Redo').click();
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toHaveCount(0);
});

test('a field renamed, then deleted', async ({ page }) => {
	const sheet = await openField(page, 'Kg');
	await sheet.getByLabel('Name').fill('Load');
	await sheet.getByRole('button', { name: 'Close' }).click();
	await undoAndRedoInToast(
		page,
		page.getByRole('columnheader', { name: 'Kg' }),
		page.getByRole('columnheader', { name: 'Load' })
	);

	await openField(page, 'Load');
	await sheet.getByRole('button', { name: 'Delete' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page.getByRole('columnheader', { name: 'Load' })).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(page.getByRole('columnheader', { name: 'Load' })).toBeVisible();
});

test('a field added from the header', async ({ page }) => {
	await page.getByRole('button', { name: 'Add a field' }).click();
	await page.getByRole('textbox', { name: 'Field name' }).fill('RPE');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Escape');
	const added = page.getByRole('columnheader', { name: 'RPE' });
	await expect(added).toBeVisible();
	await toastButton(page, 'Undo').click();
	await expect(added).toHaveCount(0);
	await toastButton(page, 'Redo').click();
	await expect(added).toBeVisible();
});

test('a sort, from its toast', async ({ page }) => {
	const kg = page.getByRole('columnheader', { name: 'Kg' });
	await columnMenu(page, 'Kg', 'Sort descending');
	await expect(kg).toHaveAttribute('aria-sort', 'descending');
	await expect(page.getByRole('status')).toContainText('Sort changed');
	await toastButton(page, 'Undo').click();
	await expect(kg).not.toHaveAttribute('aria-sort');
	await toastButton(page, 'Redo').click();
	await expect(kg).toHaveAttribute('aria-sort', 'descending');
});

test('a view added, then deleted', async ({ page }) => {
	await newView(page, 'Chart');
	await expectView(page, 'Chart');
	await toastButton(page, 'Undo').click();
	await expectViewListed(page, 'Chart', 0);
	await toastButton(page, 'Redo').click();
	await expectViewListed(page, 'Chart');

	await switchView(page, 'Chart');
	await viewSettings(page);
	await page
		.getByRole('dialog', { name: 'Display' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expectViewListed(page, 'Chart', 0);
	await toastButton(page, 'Undo').click();
	await expectViewListed(page, 'Chart');
});

test('a table deleted, and a base deleted', async ({ page }) => {
	const home = page.getByRole('main');
	const lifts = home.getByRole('link', { name: /^Lifts/u });
	const money = page.getByRole('tab', { name: 'Money' });

	await deleteTable(page);
	await expect(page).toHaveURL(/\/app$/u);
	await expect(lifts).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(lifts).toBeVisible();
	await lifts.click();
	await deleteTable(page);
	await expect(page).toHaveURL(/\/app$/u);
	await expect(lifts).toHaveCount(0);
	await undo(page);
	await expect(lifts).toBeVisible();

	await openSettings(page);
	await home.getByRole('button', { name: /^Money/u }).click();
	await menuItem(page, 'Delete').click();
	await page
		.getByRole('dialog', { name: 'Delete “Money”?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await page.getByRole('banner').getByRole('link', { name: 'Back' }).click();
	await expect(lifts).toBeVisible();
	await expect(money).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await money.click();
	await expect(home.getByRole('link', { name: /^Expenses/u })).toBeVisible();
	await toastButton(page, 'Redo').click();
	await expect(money).toHaveCount(0);
	await undo(page);
	await expect(money).toBeVisible();
});

test('a fresh change clears redo, and the keyboard reaches both', async ({ page }) => {
	await page.getByRole('gridcell', { name: 'Squat' }).dblclick();
	const editor = page.getByRole('gridcell').getByRole('textbox');
	await editor.fill('Bench');
	await editor.press('Enter');
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();

	await page.keyboard.press('Control+z');
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	await page.keyboard.press('Control+Shift+z');
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();
	await page.keyboard.press('Control+z');
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	await page.keyboard.press('Control+y');
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();

	await page.keyboard.press('Control+z');
	await expect(page.getByRole('status')).toContainText('Undid: ');
	await page.getByRole('button', { name: 'Open row' }).first().click();
	await page.getByRole('dialog').getByLabel('Kg', { exact: true }).fill('90');
	await page.getByRole('dialog').getByLabel('Kg', { exact: true }).press('Enter');
	await expect(page.getByRole('gridcell', { name: '90' })).toBeVisible();
	await page.keyboard.press('Control+Shift+z');
	await expect(page.getByRole('status')).toContainText('Nothing to redo');
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
});

test('what the assistant applied undoes after a reload, and the model hears', async ({
	page,
	context
}) => {
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_add',
					name: 'add_rows',
					input: { base: 'Gym', table: 'Lifts', rows: [{ Exercise: 'Deadlift', Kg: 140 }] }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Logged.' }] },
		{ blocks: [{ type: 'text', text: 'Understood.' }] }
	]);
	const ask = { click: (): Promise<void> => openAsk(page) };
	const close = page.locator('aside[aria-label="Ask"]').getByRole('button', { name: 'Close' });
	const thread = page.getByTestId('thread');

	await ask.click();
	await page.getByPlaceholder('Ask about your tables').fill(`${key} log a deadlift`);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(thread.getByText('Logged.')).toBeVisible();
	await close.click();
	await expect(page.getByText('2 rows')).toBeVisible();
	await page.reload();
	await ask.click();
	await expect(thread.locator('[data-status="applied"]')).toBeVisible();
	await close.click();

	await undo(page);
	await expect(page.getByText('1 row', { exact: true })).toBeVisible();
	await ask.click();
	await expect(thread.locator('[data-status="undone"]')).toBeVisible();

	await page.getByPlaceholder('Ask about your tables').fill(`${key} what is left`);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(thread.getByText('Understood.')).toBeVisible();
	const seen = await context.request.get(`${process.env.TORSEL_TEST_FAKE}/__seen?key=${key}`);
	expect(JSON.stringify((await seen.json()).requests.at(-1).messages)).toContain(
		'Undone by the person since your last reply'
	);
	await close.click();

	await redo(page);
	await expect(page.getByText('2 rows')).toBeVisible();
	await ask.click();
	await expect(thread.locator('[data-status="applied"]')).toBeVisible();
});

test('the history survives a reload', async ({ page }) => {
	await page.getByRole('gridcell', { name: 'Squat' }).dblclick();
	const editor = page.getByRole('gridcell').getByRole('textbox');
	await editor.fill('Bench');
	await editor.press('Enter');
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();

	await page.reload();
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();
	await undo(page);
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	await redo(page);
	await expect(page.getByRole('gridcell', { name: 'Bench' })).toBeVisible();
});

/** Another device writes `to` over the cell holding `from`. */
test('undo leaves alone a cell another device has changed since', async ({
	page,
	context,
	account
}) => {
	void account;
	await editCell(page, 'Squat', 'Bench');
	await writtenElsewhere(context.request, 'Bench', 'Deadlift');
	await page.reload();
	await expect(cell(page, 'Deadlift')).toBeVisible();

	await undo(page);
	await expect(page.getByText('Changed since, so left as is')).toBeVisible();
	await expect(cell(page, 'Deadlift')).toBeVisible();
});

test('undo puts back the cells still carrying what the step wrote, and says so', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.getByRole('button', { name: 'Open row' }).click();
	await page.getByRole('dialog').getByLabel('Exercise').fill('Bench');
	await page.getByRole('dialog').getByLabel('Kg', { exact: true }).fill('120');
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	await expect(cell(page, '120')).toBeVisible();
	await writtenElsewhere(context.request, 'Bench', 'Deadlift');
	await page.reload();
	await expect(cell(page, 'Deadlift')).toBeVisible();

	// Kg was typed last, so it was written in the step Ctrl+Z reaches first.
	await undo(page);
	await expect(cell(page, '100')).toBeVisible();
	await undo(page);
	await expect(page.getByText('Changed since, so left as is')).toBeVisible();
	await expect(cell(page, 'Deadlift')).toBeVisible();
});

test('undoing a change card leaves a row written to since, and says so', async ({
	page,
	context,
	account
}) => {
	void account;
	await askAddsDeadlift(page, context.request);
	await expect(page.getByTestId('thread').getByText('Logged.')).toBeVisible();
	await writtenElsewhere(context.request, 'Deadlift', 'Romanian deadlift');
	await page.reload();
	await openAsk(page);

	await askPanel(page).getByTestId('change').getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('Changed since, so left as is')).toBeVisible();
	await askPanel(page).getByRole('button', { name: 'Close' }).click();
	await expect(cell(page, 'Romanian deadlift')).toBeVisible();
});

test('undoing a change card puts back a cell the change wrote twice', async ({
	page,
	context,
	account
}) => {
	void account;
	const pull = await context.request.post('/api/sync', {
		...RETRY_RESET,
		data: { watermark: 0, push: [] }
	});
	const { records } = (await pull.json()) as { records: Rec[] };
	const squat = records.find((rec) => Object.values(rec.data).includes('Squat'));
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_twice',
					name: 'update_rows',
					input: {
						base: 'Gym',
						table: 'Lifts',
						updates: [
							{ id: squat?.id, values: { Kg: 110 } },
							{ id: squat?.id, values: { Kg: 120 } }
						]
					}
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Changed.' }] }
	]);
	await openAsk(page);
	await page.getByPlaceholder('Ask about your tables').fill(`${key} raise the squat`);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByTestId('thread').getByText('Changed.')).toBeVisible();
	await expect(cell(page, '120')).toBeVisible();
	// Reloaded, the card has no step left to undo and works from what the action says.
	await page.reload();
	await openAsk(page);

	await askPanel(page).getByTestId('change').getByRole('button', { name: 'Undo' }).click();
	await askPanel(page).getByRole('button', { name: 'Close' }).click();
	await expect(cell(page, '100')).toBeVisible();
});
