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
import { expect, seed, tablePath, test, toastButton, nameTable } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

const rows = (page: Page): Locator => page.locator('main a[data-home-row]');
const row = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });
const banner = (page: Page): Locator => page.getByRole('banner');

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

function seedTwoBases(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		for (const [baseName, tableName] of [
			['Body', 'Weigh-ins'],
			['Shopping', 'List']
		]) {
			const base = createBase(ws, baseName);
			commit(base.changes);
			commit(
				createTable(ws, base.id, tableName, [{ name: 'Name', type: 'text' }], () =>
					defaultViews(names.en)
				).changes
			);
		}
	});
}

const noSideScroll = (page: Page): Promise<boolean> =>
	page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('a line per table, the last logged first, with its own figure and no base named', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');

	await expect(rows(page)).toContainText(['Meals', 'Weigh-ins', 'Films', 'Blank']);
	await expect(page.locator('main')).not.toContainText('Mine');

	const meals = row(page, 'Meals');
	await expect(meals).toContainText('today');
	await expect(meals).toContainText('1200');
	await expect(meals).toContainText('/ 2200 kcal');
	await expect(meals.getByRole('img', { name: '1200 kcal of 2200 kcal' })).toBeVisible();

	await expect(row(page, 'Weigh-ins')).toContainText('80.5');
	await expect(row(page, 'Weigh-ins')).toContainText('−0.5 kg in 30 d');
	await expect(row(page, 'Films')).toContainText('4/5');
	await expect(row(page, 'Films')).toContainText('Dune');
	await expect(row(page, 'Blank')).toHaveText('Blank');

	const trend = meals.getByRole('img', { name: 'Last 7 days' });
	if (onPhone()) {
		await expect(trend).toBeHidden();
	} else {
		await expect(trend).toBeVisible();
		await expect(row(page, 'Weigh-ins').getByRole('img', { name: /^Trend, /u })).toBeVisible();
		await expect(row(page, 'Films').getByRole('img')).toHaveCount(0);
		await expect(page.getByText('Latest figure', { exact: true })).toBeVisible();
	}
	expect(await noSideScroll(page)).toBe(true);
});

test('a line’s + opens the entry view, or a new row where the table has none', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');

	await page.getByRole('button', { name: 'Log to Weigh-ins' }).click();
	await expect(page).toHaveURL(/\/weigh-ins\/entry$/u);

	await page.goto('/app');
	await page.getByRole('button', { name: 'Log to Films' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Title' }).fill('Arrival');
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(row(page, 'Films')).toContainText('today');
	await expect(page).toHaveURL(/\/app$/u);
});

test('on a phone, the header’s + asks what to log', async ({ page, context, account }) => {
	test.skip(!onPhone(), 'a desk has each line’s + in view');
	void account;
	await seedHome(context.request);
	await page.goto('/app');

	await banner(page).getByRole('button', { name: 'Log', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'Log' });
	await expect(sheet.getByRole('button').filter({ hasNotText: /^$/u })).toHaveText([
		'Meals',
		'Weigh-ins',
		'Films',
		'Blank'
	]);
	await sheet.getByRole('button', { name: 'Films' }).click();
	await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Title' })).toBeVisible();
});

test('a new table comes from "…" on a phone, from its button on a desk', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedHome(context.request);
	await page.goto('/app');

	const button = banner(page).getByRole('button', { name: 'New table' });
	if (onPhone()) {
		await expect(button).toBeHidden();
		await banner(page).getByRole('button', { name: 'More' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'New table' }).click();
	} else {
		await expect(banner(page).getByRole('button', { name: 'More' })).toHaveCount(0);
		// The second click of a double-click must not dismiss what the first one opened.
		await button.dblclick();
	}
	await nameTable(page, 'Drinks');
	await page.getByRole('link', { name: 'All tables' }).click();
	await expect(rows(page)).toHaveCount(5);
});

test('the home marks the table left, which opens on its view', async ({
	page,
	context,
	account
}) => {
	void account;
	const { meals, perDay } = await seedHome(context.request);
	await page.goto(tablePath(meals, perDay));
	await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();

	await page.goto('/app');
	const left = row(page, 'Meals');
	await expect(left).toHaveAttribute('aria-current', 'true');
	await expect(row(page, 'Films')).not.toHaveAttribute('aria-current', 'true');

	await left.click();
	await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();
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

test('several bases group the lines; they are managed in Settings, and deleting one asks', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedTwoBases(context.request);
	await page.goto('/app');
	await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Body', 'Shopping']);

	await banner(page).getByRole('button', { name: 'More' }).click();
	await expect(page.getByText('New table in Shopping')).toBeVisible();
	await expect(page.getByText('Delete', { exact: true })).toHaveCount(0);
	await page.keyboard.press('Escape');

	await page.goto('/app/settings');
	const shopping = page.getByRole('group', { name: 'Shopping' });
	await expect(shopping).toContainText('1 table');
	await shopping.getByRole('button', { name: 'Delete' }).click();
	const confirm = page.getByRole('dialog', { name: 'Delete “Shopping”?' });
	await expect(confirm).toContainText('Its 1 table goes with it.');
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(shopping).toBeVisible();

	await shopping.getByRole('button', { name: 'Delete' }).click();
	await confirm.getByRole('button', { name: 'Delete' }).click();
	await expect(shopping).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(shopping).toBeVisible();

	await shopping.getByRole('button', { name: 'Rename' }).click();
	const renaming = page.getByRole('dialog', { name: 'Rename base' });
	await renaming.getByRole('textbox').fill('Groceries');
	await renaming.getByRole('button', { name: 'Rename' }).click();
	await expect(page.getByRole('group', { name: 'Groceries' })).toBeVisible();

	await page.getByRole('button', { name: 'New base' }).click();
	const creating = page.getByRole('dialog', { name: 'New base' });
	await creating.getByRole('textbox').fill('Work');
	await creating.getByRole('button', { name: 'Create' }).click();
	await expect(page.getByRole('group', { name: 'Work' })).toContainText('0 tables');
});

test('an empty home offers a new table and an import', async ({ page, account }) => {
	void account;
	await page.goto('/app');
	// A phone has nothing to drop and no cells copied from a sheet.
	const empty = onPhone() ? 'No tables yet.' : 'No tables yet. Drop a CSV here or paste cells.';
	await expect(page.getByText(empty, { exact: true })).toBeVisible();
	const main = page.locator('main');
	await expect(main.getByRole('button')).toHaveText(['New table', 'Import']);
	await expect(banner(page).getByRole('button', { name: 'Log' })).toHaveCount(0);
	await expect(rows(page)).toHaveCount(0);

	await main.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await main.getByRole('button', { name: 'New table' }).click();
	await expect(page.getByRole('dialog', { name: 'New table' }).getByRole('textbox')).toBeFocused();
});

test.describe('in fr-FR', () => {
	test.use({ locale: 'fr-FR' });

	test("a figure and its last entry read in the locale's own form", async ({
		page,
		context,
		account
	}) => {
		void account;
		await seedHome(context.request);
		await page.goto('/app');
		await expect(row(page, 'Meals')).toContainText('aujourd’hui');
		await expect(row(page, 'Weigh-ins')).toContainText('80,5');
		await expect(row(page, 'Weigh-ins')).toContainText('−0,5 kg en 30 j');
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
	await page.getByRole('button', { name: 'Log set' }).click();
	await expect(page.getByText('5 rows')).toBeVisible();

	await page.goto('/app');
	await expect(row(page, 'Sets')).toContainText('Push');
	await expect(row(page, 'Sets')).toContainText('1 set');
	await expect(row(page, 'Sets')).toContainText('today');
});

test('the home shows the last weigh-in, its unit, and no figure for an unrated row', async ({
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
				['Old one', daysAgo(5), 9, 3],
				['New one', daysAgo(0), 12, null]
			]
		);
	});
	await page.goto('/app');

	await expect(row(page, 'Body')).toContainText('71 kg');
	await expect(row(page, 'Places')).toContainText('New one');
	await expect(row(page, 'Places')).not.toContainText('12');
});
