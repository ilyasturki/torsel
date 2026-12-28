import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { expect, screens, seed, tablePath, test } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

/** A computer's table opens on its rows; a phone's on the form, so it goes by the rows' address. */
function seedHome(request: APIRequestContext, { hidden = false } = {}) {
	return seed(request, (ws, commit) => {
		const home = createBase(ws, 'Home');
		commit(home.changes);
		const spending = createTable(
			ws,
			home.id,
			'Spending',
			[
				{ name: 'What', type: 'text' },
				{
					name: 'Category',
					type: 'choice',
					choices: [
						{ name: 'Food', color: 'green' },
						{ name: 'Rent', color: 'blue' }
					]
				},
				{ name: 'Note', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		commit(spending.changes);
		const [what, category, note] = spending.fieldIds;
		commit(
			insertRows(ws, spending.id, [
				{ [what]: 'Bakery', [category]: 'Food', [note]: 'Sourdough' },
				{ [what]: 'Market', [category]: 'Food' },
				{ [what]: 'January', [category]: 'Rent' }
			]).changes
		);
		commit(
			createView(ws, spending.id, {
				name: 'By category',
				type: 'chart',
				config: { kind: 'bar', x: category, agg: 'count' }
			}).changes
		);
		const rows = ws.views(spending.id).find((view) => view.type === 'grid');
		if (rows === undefined) throw new Error('no rows view');
		if (hidden) commit(updateRecord(ws, rows.id, { config: { hidden: [note] } }));
		const books = createTable(ws, home.id, 'Reading', [{ name: 'Title', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(books.changes);
		commit(insertRows(ws, books.id, [{ [books.fieldIds[0]]: 'Piranesi' }]).changes);
		const gym = createBase(ws, 'Gym');
		commit(gym.changes);
		commit(
			createTable(ws, gym.id, 'Sets', [{ name: 'Kg', type: 'number' }], () =>
				defaultViews(names.en)
			).changes
		);
		return {
			table: tablePath(spending.id),
			rows: tablePath(spending.id, rows.id),
			id: spending.id,
			view: rows.id
		};
	});
}

const banner = (page: Page): Locator => page.getByRole('banner');
const rowsFilter = (page: Page): Locator =>
	banner(page).getByRole('button', { name: 'Filter and sort' });
const line = (page: Page, what: string): Locator =>
	onPhone()
		? page.locator('[data-row]').filter({ hasText: what })
		: page.getByRole('row').filter({ hasText: what });
const chart = (page: Page): Locator => page.getByRole('img', { name: /Category/u });
const title = (page: Page): Locator => banner(page).getByRole('heading').getByRole('button');

async function find(page: Page, text: string): Promise<Locator> {
	await banner(page).getByRole('button', { name: 'Search', exact: true }).click();
	const box = page.getByRole('combobox', { name: 'Search' });
	await expect(box).toBeFocused();
	await box.fill(text);
	return page.getByRole('listbox', { name: 'Search' }).getByRole('option');
}

test('a chart is one click away, and a computer opens a table on what it last showed', async ({
	page,
	context,
	account
}) => {
	void account;
	const home = await seedHome(context.request);
	await page.goto(home.rows);
	await expect(screens(page)).toHaveText(
		onPhone() ? ['Rows', 'Form', 'By category'] : ['Rows', 'By category']
	);

	await screens(page, 'By category').click();
	await expect(chart(page)).toBeVisible();

	await page.goto('/app');
	await page
		.locator('main')
		.getByRole('link', { name: /Spending/u })
		.click();
	if (onPhone()) {
		await expect(screens(page, 'Form')).toHaveAttribute('aria-selected', 'true');
	} else {
		await expect(chart(page)).toBeVisible();
	}
});

test('a table never looked at opens on its rows on a computer, on its form on a phone', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');
	await page
		.locator('main')
		.getByRole('link', { name: /Spending/u })
		.click();
	await expect(screens(page, onPhone() ? 'Form' : 'Rows')).toHaveAttribute('aria-selected', 'true');
});

test('two clicks keep the rows of one value, and one gives the others back', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto((await seedHome(context.request)).rows);

	await rowsFilter(page).click();
	await page.getByRole('button', { name: 'Rent', exact: true }).click();
	await expect(line(page, 'January')).toBeVisible();
	await expect(line(page, 'Bakery')).toHaveCount(0);

	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveCount(0);
	await page.reload();
	await expect(banner(page).getByRole('button', { name: /^Category/u })).toContainText('Rent');
	await expect(line(page, 'Bakery')).toHaveCount(0);

	await banner(page).getByRole('button', { name: 'Stop filtering' }).click();
	await expect(line(page, 'Bakery')).toBeVisible();
});

test('the search brings a hidden column back in two clicks', async ({ page, context, account }) => {
	void account;
	await page.goto((await seedHome(context.request, { hidden: true })).rows);
	await expect(line(page, 'Bakery')).toBeVisible();
	await expect(line(page, 'Sourdough')).toHaveCount(0);

	const found = await find(page, 'note');
	await expect(found).toHaveText([/^\s*Note\s*Hidden column\s*$/u]);
	await found.click();
	await expect(line(page, 'Sourdough')).toBeVisible();
	await page.reload();
	await expect(line(page, 'Sourdough')).toBeVisible();
});

test('a value found on several rows filters, on one goes to it, even under a filter', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto((await seedHome(context.request)).rows);

	await (await find(page, 'foo')).filter({ hasText: '2 rows' }).click();
	await expect(line(page, 'January')).toHaveCount(0);
	await expect(banner(page).getByRole('button', { name: /^Category/u })).toContainText('Food');

	await (await find(page, 'janu')).click();
	await expect(line(page, 'January')).toBeVisible();
	await expect(banner(page).getByRole('button', { name: /^Category/u })).toHaveCount(0);
	if (!onPhone()) {
		await expect(page.getByRole('gridcell', { name: 'January' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	}
});

test('the search reaches other tables, this space first, and narrows to one column', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto((await seedHome(context.request)).rows);

	await expect(await find(page, 'kg')).toHaveText([/^\s*Kg\s*Sets\s*$/u]);
	const where = page.getByRole('group', { name: 'Where to search' });
	await where.getByRole('button', { name: 'Spending' }).click();
	await expect(page.getByText('Nothing found.')).toBeVisible();

	await page.getByRole('combobox', { name: 'Search' }).fill('a');
	await where.getByRole('button', { name: 'One column' }).click();
	const found = page.getByRole('listbox', { name: 'Search' }).getByRole('option');
	await found.filter({ hasText: 'What' }).click();
	await expect(found).toHaveText([/^\s*Bakery/u, /^\s*Market/u, /^\s*January/u]);

	await where.getByRole('button', { name: 'Everywhere' }).click();
	await page.getByRole('combobox', { name: 'Search' }).fill('pirane');
	await page.keyboard.press('Enter');
	await expect(banner(page).getByRole('heading', { name: 'Reading' })).toBeVisible();
	await expect(line(page, 'Piranesi')).toBeVisible();
});

test('the title lists the tables of this space only', async ({ page, context, account }) => {
	void account;
	await page.goto((await seedHome(context.request)).rows);

	await title(page).click();
	const list = page.getByRole('listbox', { name: 'Tables' });
	await expect(list.getByRole('option')).toHaveText([/^\s*Spending/u, /^\s*Reading/u]);
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(banner(page).getByRole('heading', { name: 'Reading' })).toBeVisible();
});

test('a table is renamed where its name stands', async ({ page, context, account }) => {
	void account;
	await page.goto((await seedHome(context.request)).rows);
	const heading = (name: string): Locator => banner(page).getByRole('heading', { name });
	const field = page.getByRole('textbox', { name: 'Table name' });
	const rename = async (): Promise<void> => {
		if (onPhone()) {
			await banner(page).getByRole('button', { name: 'More' }).click();
			await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
		} else {
			await title(page).dblclick();
		}
		await expect(field).toBeFocused();
	};

	await rename();
	await field.fill('Outgoings');
	await field.press('Escape');
	await expect(heading('Spending')).toBeVisible();
	await rename();
	await field.fill('Outgoings');
	await field.press('Enter');
	await expect(heading('Outgoings')).toBeVisible();
	await expect(page.getByRole('listbox')).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveCount(0);
	await page.reload();
	await expect(heading('Outgoings')).toBeVisible();
});

test('the table menu holds its few entries, and a published table the way back', async ({
	page,
	context,
	account
}) => {
	void account;
	const home = await seedHome(context.request);
	await page.goto(home.rows);
	const menu = onPhone() ? page.getByRole('dialog') : page.getByRole('menu');
	const entries = menu.getByRole(onPhone() ? 'button' : 'menuitem').filter({ hasText: /\S/u });
	const usual = [
		'Rename',
		'New display',
		'Share',
		'Export as CSV',
		'Duplicate',
		'Move to…',
		'Delete table'
	];
	const open = (): Promise<void> => banner(page).getByRole('button', { name: 'More' }).click();

	await open();
	await expect(entries).toHaveText(usual);
	await page.keyboard.press('Escape');

	const published = await page.request.post('/api/publications', { data: { view: home.view } });
	expect(published.ok(), await published.text()).toBe(true);
	const link = `/v/${((await published.json()) as { token: string }).token}`;
	const token = link.slice('/v/'.length);
	const read = () => page.request.post('/api/published', { data: { token } });
	expect((await read()).status()).toBe(200);

	await open();
	await expect(entries).toHaveText([...usual.slice(0, -1), 'Unpublish', 'Delete table']);
	await entries.filter({ hasText: 'Unpublish' }).click();
	await expect(page.getByRole('status')).toContainText('Spending');
	expect((await read()).status()).toBe(404);
});
