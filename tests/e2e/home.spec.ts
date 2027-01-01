import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import type { Value } from '../../src/lib/core/model.ts';
import { expect, seed, tablePath, test, nameTable, newTableName, allTables } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

const rows = (page: Page): Locator => page.locator('main a[data-home-row]');
const row = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });

function daysAgo(count: number): string {
	const day = new Date();
	day.setDate(day.getDate() - count);
	const two = (part: number): string => String(part).padStart(2, '0');
	return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

function seedHome(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Mine');
		commit(base.changes);

		const make = (
			name: string,
			fields: Parameters<typeof createTable>[3],
			values: (ids: string[]) => Record<string, Value>[],
			entry = true
		) => {
			const table = createTable(ws, base.id, name, fields, () =>
				defaultViews(names.en).filter((view) => entry || view.type !== 'entry')
			);
			commit(table.changes);
			const held = values(table.fieldIds);
			if (held.length > 0) commit(insertRows(ws, table.id, held).changes);
			return table;
		};

		const meals = make(
			'Meals',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Kcal', type: 'number', unit: 'kcal' }
			],
			([date, kcal]) => [
				{ [date]: daysAgo(2), [kcal]: 1900 },
				{ [date]: daysAgo(1), [kcal]: 2300 },
				{ [date]: daysAgo(0), [kcal]: 500 },
				{ [date]: daysAgo(0), [kcal]: 700 }
			]
		);
		const perDay = createView(ws, meals.id, {
			name: 'Per day',
			type: 'chart',
			config: {
				kind: 'bar',
				x: meals.fieldIds[0],
				y: meals.fieldIds[1],
				agg: 'sum',
				bucket: 'day',
				goal: 2200
			}
		});
		commit(perDay.changes);

		make(
			'Weigh-ins',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Kg', type: 'number', unit: 'kg' }
			],
			([date, kg]) => [
				{ [date]: daysAgo(40), [kg]: 82 },
				{ [date]: daysAgo(20), [kg]: 81 },
				{ [date]: daysAgo(3), [kg]: 80.5 }
			]
		);

		make(
			'Films',
			[
				{ name: 'Title', type: 'text' },
				{ name: 'Seen', type: 'date' },
				{ name: 'Rating', type: 'rating' }
			],
			([title, seen, rating]) => [{ [title]: 'Dune', [seen]: daysAgo(5), [rating]: 4 }],
			false
		);
		make('Blank', [{ name: 'Name', type: 'text' }], () => []);

		return { meals: meals.id, perDay: perDay.id };
	});
}

const noSideScroll = (page: Page): Promise<boolean> =>
	page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('a line per table in their own order, saying where it stands and its last row', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');

	await expect(rows(page)).toContainText(['Meals', 'Weigh-ins', 'Films', 'Blank']);
	await expect(page.getByRole('tab')).toHaveText(['Mine']);

	await expect(row(page, 'Meals')).toContainText('1200 kcal / 2200 kcal');
	await expect(row(page, 'Weigh-ins')).toContainText('80.5');
	await expect(row(page, 'Blank')).toHaveText(/^\s*Blank\s+0 rows\s*$/u);
	await expect(row(page, 'Films')).toContainText(/1 row\s+in \p{L}+/u);
	if (!onPhone()) {
		await expect(row(page, 'Films')).toContainText(/Dune\s*rating\s*4/u);
	}
	expect(await noSideScroll(page)).toBe(true);
});

test('a new table comes from the line under the last one', async ({ page, context, account }) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');
	// The empty home's button, on screen until the account arrives, names no space.
	await expect(rows(page)).toHaveCount(4);

	const button = page.getByRole('main').getByRole('button', { name: 'New table' });
	// The second click of a double-click must not dismiss what the first one opened.
	if (onPhone()) await button.click();
	else await button.dblclick();
	await nameTable(page, 'Drinks');
	await allTables(page).click();
	await expect(rows(page)).toHaveCount(5);
});

test('the home marks the table left', async ({ page, context, account }) => {
	void account;
	const { meals, perDay } = await seedHome(context.request);
	await page.goto(tablePath(meals, perDay));
	await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();

	await page.goto('/app');
	const left = row(page, 'Meals');
	await expect(left).toHaveAttribute('aria-current', 'true');
	await expect(row(page, 'Films')).not.toHaveAttribute('aria-current', 'true');
});

test('on a desk, the arrows walk the lines from the one left and Enter opens one', async ({
	page,
	context,
	account
}) => {
	test.skip(onPhone(), 'a keyboard and a fine pointer');
	void account;
	const { meals } = await seedHome(context.request);
	await page.goto(tablePath(meals));
	await expect(page.getByRole('heading', { name: 'Meals' })).toBeVisible();

	await page.goto('/app');
	await expect(row(page, 'Meals')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(row(page, 'Weigh-ins')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Meals' })).toBeVisible();
});

test('an empty home offers a new table and an import', async ({ page, account }) => {
	void account;
	await page.goto('/app');
	// A phone has nothing to drop and no cells copied from a sheet.
	const empty = onPhone() ? 'No tables yet.' : 'No tables yet. Drop a CSV here or paste cells.';
	await expect(page.getByText(empty, { exact: true })).toBeVisible();
	const main = page.locator('main');
	await expect(main.getByRole('button')).toHaveText(['New table', 'Import a file']);
	await expect(page.getByRole('banner').getByRole('link', { name: 'Settings' })).toBeVisible();
	await expect(rows(page)).toHaveCount(0);

	await main.getByRole('button', { name: 'Import a file' }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await main.getByRole('button', { name: 'New table' }).click();
	await expect(newTableName(page)).toBeFocused();
});

test.describe('in fr-FR', () => {
	test.use({ locale: 'fr-FR' });

	test("a figure reads in the locale's own form", async ({ page, context, account }) => {
		void account;
		await seedHome(context.request);
		await page.goto('/app');
		await expect(row(page, 'Weigh-ins')).toContainText('80,5');
	});
});

test('a set logged through a form that hides fields counts on the home at once', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const choices = (list: string[]) => list.map((name) => ({ name, color: null }));
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Workout', type: 'choice', choices: choices(['Push', 'Pull']) },
				{ name: 'Exercise', type: 'choice', choices: choices(['Bench', 'Row']) },
				{ name: 'Set', type: 'number' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Side', type: 'text' }
			],
			() => defaultViews(names.en).filter((view) => view.type !== 'entry')
		);
		commit(sets.changes);
		const [date, workout, exercise, count, reps, side] = sets.fieldIds;
		commit(
			insertRows(
				ws,
				sets.id,
				[
					[daysAgo(9), 'Pull', 'Row'],
					[daysAgo(7), 'Push', 'Bench']
				].flatMap(([day, name, lift]) =>
					[1, 2].map((at) => ({
						[date]: day,
						[workout]: name,
						[exercise]: lift,
						[count]: at,
						[reps]: 8,
						[side]: 'both'
					}))
				)
			).changes
		);
		const entry = createView(ws, sets.id, {
			name: 'Log',
			type: 'entry',
			config: { match: [workout, exercise], hidden: [side] }
		});
		commit(entry.changes);
		return tablePath(sets.id, entry.id);
	});
	await page.goto(path);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('5 rows')).toBeVisible();

	await page.goto('/app');
	await expect(row(page, 'Sets')).toContainText('today');
});

test('the home shows the last weigh-in and its unit, and a date where there is no figure', async ({
	page,
	context,
	account
}) => {
	void account;
	await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Mine');
		commit(base.changes);
		const make = (name: string, fields: Parameters<typeof createTable>[3], values: unknown[][]) => {
			const table = createTable(ws, base.id, name, fields, () => defaultViews(names.en));
			commit(table.changes);
			commit(
				insertRows(
					ws,
					table.id,
					values.map(
						(held) =>
							Object.fromEntries(held.map((value, at) => [table.fieldIds[at], value])) as Record<
								string,
								Value
							>
					)
				).changes
			);
		};
		make(
			'Body',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'kg', type: 'number' }
			],
			[
				[daysAgo(3), 70],
				[daysAgo(2), 70],
				[daysAgo(1), 70],
				[daysAgo(0), 73],
				[daysAgo(0), 71]
			]
		);
		make(
			'Places',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Seen', type: 'date' },
				{ name: 'Price', type: 'currency' },
				{ name: 'Rating', type: 'rating' }
			],
			[
				['Old one', daysAgo(Math.min(5, new Date().getDate() - 1)), 9, 3],
				['New one', daysAgo(0), 12, null]
			]
		);
	});
	await page.goto('/app');

	await expect(row(page, 'Body')).toContainText('71 kg');
	await expect(row(page, 'Places')).toContainText(/2 rows.*today/su);
});

test('a long field name gives way to the name of its table', async ({ page, context, account }) => {
	void account;
	const field = 'Average price per person with drinks and tip';
	await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Mine');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Restaurants tried this year',
			[
				{ name: 'Date', type: 'date' },
				{ name: field, type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [date, price] = table.fieldIds;
		commit(insertRows(ws, table.id, [{ [date]: daysAgo(1), [price]: 4875 }]).changes);
	});
	await page.goto('/app');

	const line = row(page, 'Restaurants');
	await expect(line).toContainText('4875');
	const cut = (text: string): Promise<boolean> =>
		line
			.getByText(text, { exact: true })
			.evaluate((element) => element.scrollWidth > element.clientWidth);
	expect(await cut('Restaurants tried this year')).toBe(false);
	expect(await cut('4875')).toBe(false);
	if (onPhone()) expect(await cut(field.toLowerCase())).toBe(true);

	// The number stays when the table's own name is too long as well.
	const long = 'Restaurants tried this year, and the ones we would go back to any day';
	await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Mine too');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			long,
			[
				{ name: 'Date', type: 'date' },
				{ name: field, type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [date, price] = table.fieldIds;
		commit(insertRows(ws, table.id, [{ [date]: daysAgo(1), [price]: 3120 }]).changes);
	});
	await page.reload();
	await page.getByRole('tab', { name: 'Mine too' }).click();
	await expect(row(page, long).getByText('3120', { exact: true })).toBeInViewport({ ratio: 1 });
});
