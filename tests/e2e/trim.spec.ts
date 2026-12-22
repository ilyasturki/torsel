import type { APIRequestContext, Page } from '@playwright/test';

import names from '../../src/lib/i18n/names.ts';
import { createBase, createTable, defaultViews, insertRows } from '../../src/lib/core/actions.ts';

import {
	cell,
	columnMenu,
	expect,
	newRowButton,
	openAsk,
	openMore,
	seed,
	tablePath,
	test,
	viewSettings
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

function seedBooks(request: APIRequestContext): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Shelf');
		commit(base.changes);
		const books = createTable(
			ws,
			base.id,
			'Books',
			[
				{ name: 'Title', type: 'text' },
				{ name: 'Pages', type: 'number' },
				{ name: 'Where', type: 'text' },
				{ name: 'Mail', type: 'email' },
				{ name: 'Read', type: 'check' },
				{ name: 'Shelf', type: 'choice', choices: [{ name: 'Lent', color: null }] }
			],
			() => defaultViews(names.en)
		);
		commit(books.changes);
		const [title, pages, where, mail, read, shelf] = books.fieldIds;
		commit(
			insertRows(ws, books.id, [
				{
					[title]: 'Dune',
					[pages]: 412,
					[where]: 'https://example.com/shelves/top/dune?edition=first',
					[mail]: 'ada@example.com',
					[read]: true,
					[shelf]: 'Lent'
				}
			]).changes
		);
		return tablePath(books.id);
	});
}

const banner = (page: Page) => page.getByRole('banner');

async function openTableMenu(page: Page) {
	await banner(page).getByRole('button', { name: 'More' }).click();
	return (name: string) =>
		page
			.getByRole('menuitem', { name, exact: true })
			.or(page.getByRole('dialog').getByRole('button', { name, exact: true }));
}

/** Controls a finger can hit that are under 44px in either direction; a checkbox counts by its label. */
function smallTargets(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const scope = document.querySelector('[role="dialog"]') ?? document.body;
		const found: string[] = [];
		for (const node of scope.querySelectorAll<HTMLElement>(
			'a[href], button, input, textarea, [role="combobox"]'
		)) {
			const target =
				node instanceof HTMLInputElement && node.type === 'checkbox'
					? (node.closest('label') ?? node)
					: node;
			const box = target.getBoundingClientRect();
			const style = getComputedStyle(node);
			// The grid's clipboard catcher lets a finger through: nothing to hit.
			if (style.pointerEvents === 'none') continue;
			if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') {
				continue;
			}
			if (box.width < 43.5 || box.height < 43.5) {
				const name = node.getAttribute('aria-label') ?? node.textContent?.trim().slice(0, 30);
				found.push(`${node.tagName} ${name} ${Math.round(box.width)}x${Math.round(box.height)}`);
			}
		}
		return found;
	});
}

let path = '';

test.beforeEach(async ({ page, context, account }) => {
	void account;
	path = await seedBooks(context.request);
	await page.goto(path);
	await expect(cell(page, 'Dune')).toBeVisible();
});

test('the header keeps filter, new row and the menu, which holds the rest', async ({ page }) => {
	for (const gone of ['Colours', 'New view', 'Settings']) {
		await expect(banner(page).getByRole('button', { name: gone })).toHaveCount(0);
		await expect(banner(page).getByRole('link', { name: gone })).toHaveCount(0);
	}
	const item = await openTableMenu(page);
	for (const kept of ['View settings', 'Rename table', 'Delete table']) {
		await expect(item(kept)).toBeVisible();
	}
	await expect(item('Export as CSV')).toHaveCount(0);
	await openMore(page);
	for (const rare of ['Duplicate table', 'Publish to web', 'Export as CSV', 'New list view']) {
		await expect(item(rare)).toBeVisible();
	}
	await page.keyboard.press('Escape');
});

test('row height, rare column actions and narrow field types sit one level deeper', async ({
	page
}) => {
	await viewSettings(page);
	const settings = page.getByRole('dialog', { name: 'View settings' });
	await expect(settings.getByRole('combobox', { name: 'Row height' })).toHaveCount(0);
	await settings.getByRole('button', { name: 'More' }).click();
	await expect(settings.getByRole('combobox', { name: 'Row height' })).toBeVisible();
	await page.keyboard.press('Escape');

	await columnMenu(page, 'Pages', 'Edit field');
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('combobox', { name: 'Type' }).click();
	const email = page.getByRole('option', { name: 'Email' });
	await expect(email).toHaveCount(0);
	await page.getByRole('button', { name: 'More types' }).click();
	await expect(email).toBeVisible();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	await columnMenu(page, 'Title', 'Duplicate');
	await expect(page.getByRole('columnheader', { name: 'Title copy' })).toBeVisible();
});

test('a condition is kept once it has a value', async ({ page }) => {
	const open = async () => {
		if (onPhone()) {
			await banner(page).getByRole('button', { name: 'More' }).click();
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^Filter/u })
				.click();
		} else
			await banner(page)
				.getByRole('button', { name: /^Filter/u })
				.click();
		return page.getByRole('dialog', { name: 'Filter' });
	};
	let editor = await open();
	await editor.getByRole('button', { name: 'Add condition' }).click();
	await expect(editor.locator('[data-condition]')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(editor).toHaveCount(0);

	editor = await open();
	await expect(editor.locator('[data-condition]')).toHaveCount(0);
	await editor.getByRole('button', { name: 'Add condition' }).click();
	const value = editor.locator('[data-condition]').getByRole('textbox', { name: 'Value' });
	await value.fill('dune');
	await value.press('Enter');
	await page.keyboard.press('Escape');
	await page.reload();
	await expect(cell(page, 'Dune')).toBeVisible();
	editor = await open();
	await expect(editor.locator('[data-condition]')).toHaveCount(1);
});

test('an https address is a short link, and a choice without a colour plain text', async ({
	page
}) => {
	const link = page.getByRole('gridcell').getByRole('link', { name: 'Open' });
	await expect(link).toHaveAttribute('href', /example\.com\/shelves/u);
	await expect(page.getByRole('grid')).not.toContainText('https://');
	const choice = page.getByRole('grid').getByText('Lent', { exact: true });
	await expect(choice).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('a new table is asked its name, and nothing is made without one', async ({ page }) => {
	await page.goto('/app');
	const rows = page.locator('main a[data-home-row]');
	await expect(rows).toHaveCount(1);
	const ask = async () => {
		if (onPhone()) {
			await banner(page).getByRole('button', { name: 'More' }).click();
			await page.getByRole('dialog').getByRole('button', { name: 'New table' }).click();
		} else {
			await banner(page).getByRole('button', { name: 'New table' }).click();
		}
		const name = page.getByRole('dialog', { name: 'New table' }).getByRole('textbox');
		await expect(name).toBeFocused();
		return name;
	};
	await ask();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(rows).toHaveCount(1);
	const name = await ask();
	await name.fill('Loans');
	await name.press('Enter');
	await expect(page.getByRole('heading', { name: 'Loans' })).toBeVisible();
});

test('a network lost while a sync is answered still turns Ask off', async ({ page }) => {
	test.skip(onPhone(), 'Ask sits in the menu there');
	const ask = banner(page).getByRole('button', { name: 'Ask', exact: true });
	await expect(ask).toBeEnabled();
	let release = (): void => undefined;
	const held = new Promise<void>((resolve) => (release = resolve));
	let asked = (): void => undefined;
	const reached = new Promise<void>((resolve) => (asked = resolve));
	await page.route('**/api/sync', async (route) => {
		asked();
		await held;
		await route.continue();
	});
	const fire = (name: string) =>
		page.evaluate((event) => window.dispatchEvent(new Event(event)), name);

	await fire('online');
	await reached;
	await fire('offline');
	await expect(ask).toBeDisabled();
	const answered = page.waitForResponse('**/api/sync');
	release();
	await (await answered).finished();
	await page.waitForTimeout(500);
	await expect(ask).toBeDisabled();

	await fire('online');
	await expect(ask).toBeEnabled();
});

test('offline, Ask stays and says why it is off', async ({ page, context }) => {
	await context.setOffline(true);
	// Before anything fails to save.
	if (!onPhone()) {
		await expect(banner(page).getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
		await page.keyboard.press('ControlOrMeta+k');
		await expect(page.getByRole('status').filter({ hasText: 'Needs a connection' })).toBeVisible();
		await expect(page.locator('aside[aria-label="Ask"]')).toBeHidden();
	}
	await newRowButton(page).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Title').fill('Emma');
	await sheet.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText(/^Offline,/u)).toBeVisible();

	if (onPhone()) {
		await banner(page).getByRole('button', { name: 'More' }).click();
		const ask = page.getByRole('dialog').getByRole('button', { name: /^Ask/u });
		await expect(ask).toContainText('Needs a connection');
		await expect(ask).toBeDisabled();
		await page.keyboard.press('Escape');
	} else {
		const ask = banner(page).getByRole('button', { name: 'Ask', exact: true });
		await expect(ask).toBeDisabled();
		await ask.hover();
		await expect(page.getByRole('tooltip')).toHaveText('Needs a connection');
	}

	await context.setOffline(false);
	await expect(page.getByText(/^Offline,/u)).toHaveCount(0, { timeout: 90_000 });
	await openAsk(page);
	await expect(page.locator('aside[aria-label="Ask"]')).toBeVisible();
});

test('on a phone every control is a finger high, and fields are 16px', async ({ page }) => {
	test.skip(!onPhone(), 'a mouse needs neither');
	expect(await smallTargets(page), 'the grid').toEqual([]);

	await newRowButton(page).click();
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByLabel('Title')).toHaveCSS('font-size', '16px');
	expect(await smallTargets(page), 'the row dialog').toEqual([]);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	await (await openTableMenu(page))('View settings').click();
	await expect(page.getByRole('dialog', { name: 'View settings' })).toBeVisible();
	expect(await smallTargets(page), 'view settings').toEqual([]);

	await page.goto(`${path}/entry`);
	await expect(page.getByRole('main').getByRole('button', { name: 'Add' })).toBeVisible();
	expect(await smallTargets(page), 'the entry view').toEqual([]);

	await page.goto('/app');
	await expect(page.locator('main a[data-home-row]')).toHaveCount(1);
	expect(await smallTargets(page), 'the home').toEqual([]);
});
