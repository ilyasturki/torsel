import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext } from '@playwright/test';

import { createBase, createTable, defaultViews, createView } from '../../src/lib/core/actions.ts';
import { expect, expectView, newView, seed, switchView, tablePath, test } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

function seedViews(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const sets = createTable(ws, base.id, 'Sets', [{ name: 'Kg', type: 'number' }], () =>
			defaultViews(names.en)
		);
		commit(sets.changes);
		for (const [name, type] of [
			['Trend', 'chart'],
			['Log', 'list']
		] as const) {
			commit(createView(ws, sets.id, { name, type, config: {} }).changes);
		}
		return tablePath(sets.id);
	});
}

test('a chart opens from its tab, and back returns to the rows', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto('/app');
	const path = await seedViews(context.request);
	await page.goto(path);
	await expect(page).toHaveURL(/\/sets$/u);
	const rows = page.url();
	await switchView(page, 'Trend');
	await expect(page).toHaveURL(/\/trend$/u);
	await expectView(page, 'Trend');
	await page.goBack();
	await expect(page).toHaveURL(rows);
	await expect(
		page.getByRole('grid').or(page.getByText('This table is empty.')).first()
	).toBeVisible();
});

test('on a phone a table opens on its form, and its rows and chart are one tap away', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'a desk opens on the rows');
	void account;
	await seedViews(context.request);
	await page.goto('/app');
	await page.locator('main a[data-home-row]').click();
	await expect(page).toHaveURL(/\/entry$/u);
	await switchView(page, 'Rows');
	await expect(
		page.getByRole('grid').or(page.getByText('This table is empty.')).first()
	).toBeVisible();
	await switchView(page, 'Trend');
	await expect(page).toHaveURL(/\/trend$/u);
	await switchView(page, 'Form');
	await expect(page).toHaveURL(/\/entry$/u);
});

test('a chart is added in two taps', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedViews(context.request));

	await newView(page, 'Chart');
	await expectView(page, 'Chart');
});
