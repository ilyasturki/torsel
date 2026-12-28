import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import type { Value, ViewConfig } from '../../src/lib/core/model.ts';
import {
	newTableName,
	expect,
	mint,
	rpc,
	seed,
	tableList,
	tableMenu,
	tablePath,
	test,
	viewSettings
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

function seedBooks(
	request: APIRequestContext,
	{ rows = true, config }: { rows?: boolean; config?: (fields: string[]) => ViewConfig } = {}
) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Shelf');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Books',
			[
				{ name: 'Title', type: 'text' },
				{ name: 'Publication year', type: 'number' },
				{ name: 'Recommended by', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [title, year] = table.fieldIds;
		if (rows) commit(insertRows(ws, table.id, [{ [title]: 'Dune', [year]: 1965 }]).changes);
		const grid = ws.views(table.id).find((view) => view.type === 'grid')?.id ?? '';
		if (config !== undefined) {
			commit(updateRecord(ws, grid, { config: config(table.fieldIds) as Value }));
		}
		return { table: table.id, grid, fields: table.fieldIds };
	});
}

/** A long press where there is a finger, a right click where there is a mouse. */
async function hold(page: Page, target: Locator): Promise<void> {
	if (!onPhone()) return target.click({ button: 'right' });
	const box = await target.boundingBox();
	if (box === null) throw new Error('nothing to hold');
	const touch = await page.context().newCDPSession(page);
	await touch.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
	});
	await expect(page.getByRole('dialog').or(page.getByRole('menu'))).toBeVisible();
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await touch.detach();
}

function broken(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	return errors;
}

const signIn = (page: Page): Locator =>
	page.getByRole('main').getByRole('link', { name: /^(Sign in|Se connecter)$/u });

test('signed out, the empty home offers to sign in and says what an account brings', async ({
	page
}) => {
	await page.goto('/app');
	await expect(signIn(page)).toBeVisible();
	await expect(page.getByRole('main')).toContainText(
		'With an account, ask in your own words and find your tables on every device.'
	);
	await page.getByRole('button', { name: 'New table' }).click();
	await expect(newTableName(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await page.goBack();
	await page.getByRole('button', { name: 'Undo' }).click();
	await signIn(page).click();
	await expect(page).toHaveURL(/\/app\/login/u);
});

test('where no account can be created, the empty home promises none', async ({ page }) => {
	await page.route('**/api/auth/config', async (route) => {
		const response = await route.fetch();
		await route.fulfill({ response, json: { ...(await response.json()), signUp: false } });
	});
	const asked = page.waitForResponse('**/api/auth/config');
	await page.goto('/app');
	await asked;
	await expect(signIn(page)).toBeVisible();
	await expect(page.getByRole('main')).not.toContainText('With an account');
});

test.describe('en français', () => {
	test.use({ locale: 'fr-FR' });

	test('déconnecté, l’accueil vide propose de se connecter', async ({ page }) => {
		await page.goto('/app');
		await expect(signIn(page)).toHaveText('Se connecter');
		await expect(page.getByRole('main')).toContainText(
			'Avec un compte, demande avec tes mots et retrouve tes tables sur tous tes appareils.'
		);
	});
});

test('two spaces and two tables of one name hold in tabs, menus, pickers and settings', async ({
	page,
	context,
	account
}) => {
	void account;
	const errors = broken(page);
	const tables = await seed(context.request, (ws, commit) =>
		['Ada', 'Grace'].map((who) => {
			const base = createBase(ws, 'Tables');
			commit(base.changes);
			return ['Films', 'Films'].map((name, at) => {
				const table = createTable(ws, base.id, name, [{ name: 'Name', type: 'text' }], () =>
					defaultViews(names.en)
				);
				commit(table.changes);
				commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: `${who} ${at}` }]).changes);
				return table.id;
			});
		})
	);
	await page.goto('/app');
	const tabs = page.getByRole('tab', { name: 'Tables' });
	await expect(tabs).toHaveCount(2);
	const rows = page.locator('main a[data-home-row]');
	await expect(rows).toHaveCount(2);
	await tabs.nth(1).click();
	await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

	await hold(page, rows.first());
	await page
		.getByRole('menuitem', { name: 'Move to…' })
		.or(page.getByRole('dialog').getByRole('button', { name: 'Move to…' }))
		.click();
	await expect(page.getByRole('dialog').getByRole('button', { name: /^Tables/u })).toHaveCount(2);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await hold(page, tabs.nth(1));
	await expect(page.getByRole('menu').or(page.getByRole('dialog'))).toContainText('Rename');
	await page.keyboard.press('Escape');

	await page.goto(tablePath(tables[0][0]));
	const list = await tableList(page);
	await expect(list.getByRole('option', { name: /^Films/u })).toHaveCount(4);
	await page.keyboard.press('Escape');

	await page.goto('/app/settings');
	await expect(page.getByRole('main').getByText('Tables', { exact: true })).toHaveCount(2);
	expect(errors).toEqual([]);
});

test('the filter opens beside its button after another table’s "…"', async ({
	page,
	context,
	account
}) => {
	void account;
	test.skip(onPhone(), 'a drawer on a phone, anchored on nothing');
	const [books, other] = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Shelf');
		commit(base.changes);
		return ['Books', 'Records'].map((name) => {
			const table = createTable(ws, base.id, name, [{ name: 'Year', type: 'number' }], () =>
				defaultViews(names.en)
			);
			commit(table.changes);
			const [year] = table.fieldIds;
			commit(insertRows(ws, table.id, [{ [year]: 1965 }]).changes);
			const grid = ws.views(table.id).find((view) => view.type === 'grid')?.id ?? '';
			if (name === 'Books') {
				const filters = [{ field: year, op: 'gt', value: 1900 }];
				commit(updateRecord(ws, grid, { config: { filters } as Value }));
			}
			return { table: table.id };
		});
	});
	await page.goto(tablePath(other.table));
	await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
	await expect(page.getByRole('menu')).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('banner').getByRole('link', { name: 'All tables' }).click();
	await expect(page).toHaveURL(/\/app$/u);
	await page.locator(`main a[data-table="${books.table}"]`).click();
	await page.getByRole('button', { name: 'Filter (1)' }).click();
	const panel = page.getByRole('dialog', { name: 'Filter' });
	await expect(panel).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);
	await expect(
		page.getByRole('banner').getByRole('button', { name: 'More', exact: true })
	).toBeFocused();
});

test('the Display sheet never acts on another view once its own is gone', async ({
	page,
	context,
	account
}) => {
	void account;
	const books = await seedBooks(context.request);
	const made = await rpc(context.request, await mint(context.request), 'create_view', {
		base: 'Shelf',
		table: 'Books',
		type: 'list',
		name: 'Wishlist'
	});
	expect(made.isError ?? false, made.content[0].text).toBe(false);
	const { id } = JSON.parse(made.content[0].text) as { id: string };
	await page.goto(tablePath(books.table));
	await page
		.getByRole('banner')
		.getByRole('button', { name: /^(More|Plus)$/u })
		.click();
	await page
		.getByRole('menuitem', { name: 'Wishlist' })
		.or(page.getByRole('dialog').getByRole('link', { name: 'Wishlist' }))
		.or(page.getByRole('dialog').getByRole('button', { name: 'Wishlist' }))
		.click();
	await expect(page).toHaveURL(/wishlist/u);
	await viewSettings(page);
	const sheet = page.getByRole('dialog', { name: 'Display' });
	await expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('Wishlist');

	await rpc(context.request, await mint(context.request), 'delete', { base: 'Shelf', id });
	const synced = page.waitForResponse(
		(response) => response.url().endsWith('/api/sync') && response.ok()
	);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await synced;
	await expect(sheet).toHaveCount(0);
});

test('a sort set twice on one field opens, and the assistant sets it once', async ({
	page,
	context,
	account
}) => {
	void account;
	const errors = broken(page);
	const books = await seedBooks(context.request, {
		config: ([, year]) => ({
			sort: [
				{ field: year, dir: 'asc' },
				{ field: year, dir: 'desc' }
			]
		})
	});
	await page.goto(tablePath(books.table));
	await tableMenu(page, 'Sort');
	const panel = page.getByRole('dialog', { name: 'Sort' });
	await expect(panel.getByRole('button', { name: 'Stop sorting by Publication year' })).toHaveCount(
		2
	);
	expect(errors).toEqual([]);

	const updated = await rpc(context.request, await mint(context.request), 'update_view', {
		base: 'Shelf',
		table: 'Books',
		view: books.grid,
		config: {
			sort: [
				{ field: 'Title', dir: 'asc' },
				{ field: 'Title', dir: 'desc' }
			]
		}
	});
	expect(updated.isError ?? false, updated.content[0].text).toBe(false);
	await page.reload();
	await tableMenu(page, 'Sort');
	await expect(panel.getByRole('button', { name: 'Stop sorting by Title' })).toHaveCount(1);
});

test('an empty table shows its column titles whole', async ({ page, context, account }) => {
	void account;
	test.skip(onPhone(), 'measured on the desk');
	const books = await seedBooks(context.request, { rows: false });
	await page.goto(tablePath(books.table));
	for (const name of ['Publication year', 'Recommended by']) {
		const title = page
			.getByRole('columnheader', { name, exact: true })
			.getByText(name, { exact: true });
		await expect(title).toBeVisible();
		await expect
			.poll(() => title.evaluate((node) => node.scrollWidth - node.clientWidth))
			.toBeLessThanOrEqual(0);
	}
});

test.describe('with motion', () => {
	test.use({ contextOptions: { reducedMotion: 'no-preference' } });

	test('a phone moves from the form to the rows', async ({ page, context, account }) => {
		void account;
		test.skip(!onPhone(), 'a desk swaps its screens at once');
		const books = await seedBooks(context.request);
		await page.goto('/app');
		await page.locator(`main a[data-table="${books.table}"]`).click();
		const rows = page.getByRole('link', { name: /^All rows/u });
		await expect(rows).toBeVisible();
		await page.evaluate(() => {
			const seen: string[] = [];
			(window as unknown as { moves: string[] }).moves = seen;
			new MutationObserver(() => {
				const move = document.documentElement.dataset.move;
				if (move !== undefined) seen.push(move);
			}).observe(document.documentElement, { attributeFilter: ['data-move'] });
		});
		await rows.click();
		await expect(page.locator('[data-row]').first()).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { moves: string[] }).moves))
			.toContain('screen-in');
	});
});
