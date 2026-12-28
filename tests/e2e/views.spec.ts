import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import { createBase, createTable, defaultViews, createView } from '../../src/lib/core/actions.ts';
import {
	expect,
	expectView,
	expectViews,
	newView,
	seed,
	switchView,
	tablePath,
	test,
	toastButton
} from './harness.ts';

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

const display = (page: Page): Locator => page.getByRole('dialog', { name: 'Display' });

test('the miniature opens the chart, and back returns to the rows', async ({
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
	await page.getByRole('link', { name: 'See the chart: Trend' }).click();
	await expect(page).toHaveURL(/\/trend$/u);
	await expect(page.getByRole('heading', { name: 'Trend' })).toBeVisible();
	await expect(page.locator('[data-chart-mini]')).toHaveCount(0);
	await page.getByRole('banner').getByRole('link', { name: 'Sets', exact: true }).first().click();
	await expect(page).toHaveURL(rows);
	await expect(
		page.getByRole('grid').or(page.getByText('This table is empty.')).first()
	).toBeVisible();
});

test('on a phone a table opens on its form, and all its rows are one tap away', async ({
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
	await page.getByRole('link', { name: 'All rows' }).click();
	await expect(
		page.getByRole('grid').or(page.getByText('This table is empty.')).first()
	).toBeVisible();
	const rows = page.url();
	await page.locator('[data-chart-mini]').click();
	await expect(page).toHaveURL(/\/trend$/u);
	await page.getByRole('banner').getByRole('link', { name: 'Sets' }).click();
	await expect(page).toHaveURL(rows);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page).toHaveURL(/\/entry$/u);
});

test('a chart is added in two taps', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedViews(context.request));

	await newView(page, 'Chart');
	await expectView(page, 'Chart');
});
