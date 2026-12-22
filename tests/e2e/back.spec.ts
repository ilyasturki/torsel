import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Page } from '@playwright/test';

import { createBase, createTable, createView, defaultViews } from '../../src/lib/core/actions.ts';
import { expect, seed, tablePath, test } from './harness.ts';

function seedTable(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const entry = createView(ws, table.id, { name: 'Log', type: 'entry', config: {} });
		commit(entry.changes);
		const list = createView(ws, table.id, { name: 'All', type: 'list', config: {} });
		commit(list.changes);
		return { list: tablePath(table.id, list.id) };
	});
}

/** The home, then the table through a link, so there is a page to go back to. */
async function arrive(page: Page): Promise<void> {
	await page.goto('/app');
	await page.locator('[data-home-row]').first().click();
	await expect(page).toHaveURL(/\/app\/t\//u);
}

const moreButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'More' });
const layer = (page: Page) => page.getByRole('menu').or(page.getByRole('dialog'));

test('Back closes the menu first, then leaves the page', async ({ page, context, account }) => {
	void account;
	await seedTable(context.request);
	await arrive(page);
	const table = page.url();

	await moreButton(page).click();
	await expect(layer(page)).toBeVisible();
	await page.goBack();
	await expect(layer(page)).toHaveCount(0);
	expect(page.url()).toBe(table);

	await page.goBack();
	await expect(page).toHaveURL(/\/app$/u);
});

test('a menu closed by hand leaves no extra Back', async ({ page, context, account }) => {
	void account;
	await seedTable(context.request);
	await arrive(page);

	await moreButton(page).click();
	await expect(layer(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(layer(page)).toHaveCount(0);
	await page.waitForTimeout(200);
	await page.goBack();
	await expect(page).toHaveURL(/\/app$/u);
});

test('a sheet closed and a page left in the same tick lands there', async ({
	page,
	context,
	account
}) => {
	void account;
	const paths = await seedTable(context.request);
	await arrive(page);
	await page.goto(paths.list);
	await expect(page).toHaveURL(/\/all$/u);
	const table = page.url();
	await page.getByRole('banner').getByRole('button', { name: 'New row' }).click();
	await expect(page.getByRole('dialog')).toBeVisible();

	await page.evaluate(() => {
		document.querySelector<HTMLElement>('[role=dialog] button[aria-label=Close]')?.click();
		document.querySelector<HTMLElement>('a[aria-label="All tables"]')?.click();
	});
	await expect(page).toHaveURL(/\/app$/u);
	await page.waitForTimeout(300);
	await expect(page).toHaveURL(/\/app$/u);

	await page.goBack();
	await expect(page).toHaveURL(table);
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Back on a half-written row asks, and keeps what was typed', async ({
	page,
	context,
	account
}) => {
	void account;
	const paths = await seedTable(context.request);
	await arrive(page);
	await page.goto(paths.list);
	// The app swaps the ids in the address for names once it has loaded.
	await expect(page).toHaveURL(/\/all$/u);
	const table = page.url();
	await page.getByRole('banner').getByRole('button', { name: 'New row' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('textbox').first().fill('squat');
	await page.goBack();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.waitForTimeout(300);
	await page.goBack();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(sheet.getByRole('textbox').first()).toHaveValue('squat');
	expect(page.url()).toBe(table);
});

test('what was typed in an entry view survives Back', async ({ page, context, account }) => {
	void account;
	await seedTable(context.request);
	// Through the app's own links: a document load would start a new app.
	await arrive(page);
	if (test.info().project.name === 'phone') {
		await page.locator('[data-view-menu]').click();
		await page.getByRole('menu').getByText('Log', { exact: true }).click();
	} else {
		await page.getByRole('link', { name: 'Log', exact: true }).click();
	}
	const field = page.getByRole('combobox', { name: 'Exercise' });
	await field.fill('dips');
	await page.goBack();
	await expect(field).toHaveCount(0);
	await page.goForward();
	await expect(field).toHaveValue('dips');
});
