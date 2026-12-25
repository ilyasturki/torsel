import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { expect, openMore, seed, tablePath, test, viewSettings } from './harness.ts';

test.beforeEach(() => {
	test.skip(test.info().project.name !== 'phone', 'a phone reads rows as a list');
});

function seedSpending(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const spending = createTable(
			ws,
			base.id,
			'Spending',
			[
				{ name: 'Label', type: 'text' },
				{ name: 'Day', type: 'date' },
				{ name: 'Amount', type: 'number' },
				{
					name: 'Kind',
					type: 'choice',
					choices: [
						{ name: 'food', color: null },
						{ name: 'home', color: null }
					]
				},
				{ name: 'Note', type: 'longtext' }
			],
			() => defaultViews(names.en)
		);
		commit(spending.changes);
		const [label, day, amount, kind, note] = spending.fieldIds;
		commit(
			insertRows(ws, spending.id, [
				{
					[label]: 'Bread',
					[day]: '2026-10-02',
					[amount]: 3,
					[kind]: 'food',
					[note]: 'rye, sliced'
				},
				{ [label]: 'Lamp', [day]: '2026-10-09', [amount]: 40, [kind]: 'home' },
				{ [label]: 'Apples', [day]: '2026-10-05', [amount]: 5, [kind]: 'food' }
			]).changes
		);
		commit(updateRecord(ws, spending.viewIds[0], { config: { totals: { [amount]: 'sum' } } }));
		return tablePath(spending.id);
	});
}

test('a phone lists rows newest first, finds, sorts and opens them', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seedSpending(context.request);
	await page.goto(path);

	const rows = page.locator('[data-row]');
	await expect(rows).toContainText(['Lamp', 'Apples', 'Bread']);
	await expect(page.getByRole('grid')).toHaveCount(0);
	await expect(rows.first()).toContainText('40');
	await expect(rows.first()).toContainText('home');
	await expect(page.getByRole('button', { name: /Sum of Amount 48/u })).toBeVisible();

	// What is written only in a long text is still found, though no line shows it.
	await page.getByRole('searchbox', { name: 'Find' }).fill('sliced');
	await expect(rows).toContainText(['Bread']);
	await page.getByRole('searchbox', { name: 'Find' }).fill('zebra');
	await expect(rows).toHaveCount(0);
	await expect(page.getByText('No match')).toBeVisible();
	await page.getByRole('searchbox', { name: 'Find' }).fill('');

	await page.getByRole('button', { name: 'Sort', exact: true }).click();
	await expect(page.getByRole('dialog').getByRole('button', { name: 'Add a sort' })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Filter', exact: true }).click();
	await expect(
		page.getByRole('dialog').getByRole('button', { name: 'Add condition' })
	).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await viewSettings(page);
	await page.getByRole('button', { name: 'Options for Amount' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Sort ascending' }).click();
	await expect(rows).toContainText(['Bread', 'Apples', 'Lamp']);

	await rows.filter({ hasText: 'Apples' }).getByRole('button').click();
	await expect(page.getByRole('dialog', { name: 'Apples' })).toBeVisible();
});

test('a long press on a phone row offers to delete it, and undo brings it back', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSpending(context.request));
	const rows = page.locator('[data-row]');

	await rows.filter({ hasText: 'Lamp' }).getByRole('button').click({ button: 'right' });
	await page.getByRole('dialog').getByRole('button', { name: 'Delete row' }).click();
	await expect(rows).toContainText(['Apples', 'Bread']);
	await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect(rows).toContainText(['Lamp', 'Apples', 'Bread']);
});

test('a phone folds groups, adds a row and replaces text on a table with no form', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const shops = createTable(
			ws,
			base.id,
			'Shops',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Area', type: 'choice', choices: [{ name: 'north', color: null }] }
			],
			() => [defaultViews(names.en)[0]]
		);
		commit(shops.changes);
		const [name, area] = shops.fieldIds;
		commit(
			insertRows(ws, shops.id, [
				{ [name]: 'Old baker', [area]: 'north' },
				{ [name]: 'Florist', [area]: null }
			]).changes
		);
		commit(updateRecord(ws, shops.viewIds[0], { config: { group: area } }));
		return tablePath(shops.id);
	});
	await page.goto(path);
	const rows = page.locator('[data-row]');
	const north = page.getByRole('button', { name: /^north 1$/u });
	await expect(rows).toContainText(['Old baker', 'Florist']);
	await north.click();
	await expect(rows).toContainText(['Florist']);
	await expect(rows).toHaveCount(1);
	await north.click();
	await expect(rows).toHaveCount(2);

	await page.getByRole('searchbox', { name: 'Find' }).fill('flor');
	await expect(rows).toContainText(['Florist']);
	await expect(north).toHaveCount(0);
	await page.getByRole('searchbox', { name: 'Find' }).fill('');

	await page.getByRole('button', { name: 'Add', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'New row' });
	await sheet.getByRole('textbox', { name: 'Name' }).fill('Old tailor');
	await sheet.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(rows.filter({ hasText: 'Old tailor' })).toBeVisible();

	await viewSettings(page);
	await page.getByRole('button', { name: 'Options for Name' }).click();
	await expect(page.getByRole('dialog', { name: 'Display' })).toHaveCount(0);
	await openMore(page);
	await page.getByRole('dialog').getByRole('button', { name: 'Find and replace' }).click();
	await page.getByRole('textbox', { name: 'Find', exact: true }).fill('Old');
	await page.getByRole('textbox', { name: 'Replace with' }).fill('New');
	await page.getByRole('button', { name: 'Replace all' }).click();
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(rows.filter({ hasText: 'New baker' })).toBeVisible();
	await expect(rows.filter({ hasText: 'New tailor' })).toBeVisible();
});
