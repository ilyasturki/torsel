import names from '../../src/lib/i18n/names.ts';
import viewWords from '../../src/lib/i18n/views.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	chartSettings,
	expect,
	tableMenu,
	seed,
	tablePath,
	test,
	viewSettings
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

function seedWeighIns(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Body');
		commit(base.changes);
		const weights = createTable(
			ws,
			base.id,
			'Weigh-ins',
			[
				{ name: 'Day', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(weights.changes);
		const [day, kg] = weights.fieldIds;
		commit(
			insertRows(ws, weights.id, [
				{ [day]: '2026-10-26', [kg]: 10088.4 },
				{ [day]: '2026-10-27', [kg]: 10087.9 },
				{ [day]: '2026-10-28', [kg]: 10088.1 }
			]).changes
		);
		const trend = createView(ws, weights.id, {
			name: 'Trend',
			type: 'chart',
			config: { kind: 'line', x: day, agg: 'avg', y: kg }
		});
		commit(trend.changes);
		return tablePath(weights.id, trend.id);
	});
}

/** Points at the chart a fraction of the way across its plot, by mouse or by finger. */
async function pointAt(page: Page, chart: Locator, across: number): Promise<void> {
	const box = await chart.boundingBox();
	if (box === null) throw new Error('no chart');
	const x = box.x + box.width * across;
	const y = box.y + box.height / 2;
	if (onPhone()) await page.touchscreen.tap(x, y);
	else await page.mouse.move(x, y);
}

test('a chart reads out the value under the pointer, and from the keyboard', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedWeighIns(context.request));
	const chart = page.getByRole('img', { name: 'Average kg per Day' });
	const readout = page.getByTestId('chart-readout');
	await expect(chart).toBeVisible();
	await expect(chart).toContainText('10,088');
	await expect(chart).toContainText(/(Oct|Nov) \d+/u);

	await pointAt(page, chart, 0.97);
	await expect(readout).toContainText('Oct 28');
	await expect(readout).toContainText('10,088.1');

	await chart.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(readout).toContainText('Oct 27');
	await expect(readout).toContainText('10,087.9');
	await page.keyboard.press('Escape');
	await expect(readout).toHaveCount(0);
});

test.describe('in French', () => {
	test.use({ locale: 'fr-FR' });

	test("a chart's axes and readout use the locale's own forms", async ({
		page,
		context,
		account
	}) => {
		void account;
		await page.goto(await seedWeighIns(context.request));
		const name = viewWords.fr.chartName(viewWords.fr.chartValue.avg('kg'), 'Day');
		const chart = page.getByRole('img', { name });
		await expect(chart).toContainText(/\d+ (oct|nov)\./u);
		await expect(chart).toContainText(/10\s088/u);

		await pointAt(page, chart, 0.03);
		await expect(page.getByTestId('chart-readout')).toContainText(/10\s088,4/u);
	});

	test('a chart reads its settings as a French sentence', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedWeighIns(context.request));
		await expect(page.getByTestId('chart-line')).toHaveCount(0);
		await chartSettings(page, viewWords.fr.chartSettings);
		await expect(page.getByTestId('chart-line')).toHaveText(
			/^Moyenne\s*de\s*Kg\s*par\s*jour\s*selon\s*Day\s*$/u
		);
	});
});

test('a new chart starts from a guess, and its sentence sets it as it is picked', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedWeighIns(context.request));
	await tableMenu(page, 'New chart');
	const chart = page.getByRole('img', { name: 'Average kg per Day' });
	await expect(chart.locator('[data-step]')).toHaveCount(2);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await chartSettings(page);
	await expect(page.getByTestId('chart-line')).toHaveText(
		/^Average\s*of\s*Kg\s*by\s*Day\s*per\s*day\s*$/u
	);
	await page
		.getByRole('group', { name: 'Chart kind' })
		.getByRole('button', { name: 'Bars' })
		.click();
	await expect(chart.locator('[data-step]')).toHaveCount(0);
	await expect(page.getByRole('status')).toContainText(/"Average kg" changed/iu);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(chart.locator('[data-step]')).toHaveCount(2);

	await page.getByRole('button', { name: 'Calculation: Average' }).click();
	await (
		onPhone()
			? page.getByRole('option', { name: 'Row count' })
			: page.getByRole('menuitem', { name: 'Row count' })
	).click();
	await expect(page.getByRole('img', { name: 'Row count per Day' })).toBeVisible();
	await expect(page.getByTestId('chart-line')).toHaveText(/^Row count\s*by\s*Day\s*per\s*day\s*$/u);
});

function ago(days: number): string {
	return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

/** Meals over three months, three a day, none today. */
function seedMeals(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Food');
		commit(base.changes);
		const meals = createTable(
			ws,
			base.id,
			'Meals',
			[
				{ name: 'Meal', type: 'text' },
				{ name: 'Day', type: 'date' },
				{ name: 'Kcal', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(meals.changes);
		const [meal, day, kcal] = meals.fieldIds;
		commit(
			insertRows(
				ws,
				meals.id,
				[80, 4, 2, 1].flatMap((back) =>
					['Breakfast', 'Lunch'].map((name, at) => ({
						[meal]: name,
						[day]: ago(back),
						[kcal]: 500 + at * 100
					}))
				)
			).changes
		);
		const view = createView(ws, meals.id, { name: 'Trend', type: 'chart', config: {} });
		commit(view.changes);
		return tablePath(meals.id, view.id);
	});
}

test('a chart adds meals up by day, leaves room for missing days and counts down to a goal', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedMeals(context.request));
	const chart = page.getByRole('img', { name: 'Sum of kcal per Day' });
	await expect(chart).toBeVisible();

	// Four days of meals over eighty: the bars stand by date, not side by side.
	const xs = await chart
		.locator('rect')
		.evaluateAll((bars) => bars.map((bar) => Number(bar.getAttribute('x'))));
	expect(xs).toHaveLength(4);
	expect(xs[1] - xs[0]).toBeGreaterThan((xs[3] - xs[2]) * 20);

	await chartSettings(page);
	await page.getByRole('button', { name: 'Goal: Add goal' }).click();
	await page.getByRole('textbox', { name: 'Goal' }).fill('abc');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('alert')).toHaveText('Not a number');
	await page.getByRole('textbox', { name: 'Goal' }).fill('2,200');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);
	await expect(page.getByTestId('chart-gap')).toHaveText('2200 left');
	await expect(page.getByRole('button', { name: 'Goal: Goal 2200' })).toBeVisible();
	await page.keyboard.press('Escape');

	// It is saved, and the period switch is not.
	await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: '1M' }).click();
	await expect(chart.locator('rect')).toHaveCount(3);
	await page.reload();
	await expect(chart.locator('rect')).toHaveCount(4);
	await expect(page.getByTestId('chart-gap')).toHaveText('2200 left');
});

test('a tapped point shows its value and opens the rows behind it', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedMeals(context.request));
	const chart = page.getByRole('img', { name: 'Sum of kcal per Day' });
	await expect(chart).toBeVisible();
	// The day before the latest meals holds some too: the same total.
	await expect(page.getByTestId('chart-change')).toHaveText(/^±0 vs /u);

	const box = await chart.boundingBox();
	if (box === null) throw new Error('no chart');
	const at = { x: box.x + box.width - 14, y: box.y + box.height / 2 };
	if (onPhone()) await page.touchscreen.tap(at.x, at.y);
	else await page.mouse.click(at.x, at.y);
	const readout = page.getByTestId('chart-readout');
	await expect(readout).toContainText('1100');
	await readout.getByRole('button', { name: 'Show rows' }).click();
	const list = page.getByRole('dialog');
	await expect(list.getByRole('button')).toContainText(['Breakfast', 'Lunch']);
	await list.getByRole('button', { name: /Lunch/u }).click();
	await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Meal' })).toHaveValue(
		'Lunch'
	);
});

test('a chart number opens selected, so typing replaces it', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedMeals(context.request));
	await chartSettings(page);
	await page
		.getByRole('group', { name: 'Chart kind' })
		.getByRole('button', { name: 'Line' })
		.click();

	for (const [name, unset, first, second, set] of [
		['Rolling average', 'No average', '7', '14', (days: string) => `${days}-day average`],
		['Goal', 'Add goal', '2200', '1800', (kcal: string) => `Goal ${kcal}`]
	] as const) {
		const box = page.getByRole('textbox', { name });
		await page.getByRole('button', { name: `${name}: ${unset}` }).click();
		await box.fill(first);
		await page.keyboard.press('Enter');
		// The toast lies over the sheet, and a mouse resting on it would keep it there.
		await page.mouse.move(0, 0);
		await expect(page.getByRole('status').filter({ hasText: 'changed' })).toHaveCount(0);
		await page.getByRole('button', { name: `${name}: ${set(first)}` }).click();
		await expect
			.poll(() =>
				box.evaluate((input: HTMLInputElement) =>
					input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0)
				)
			)
			.toBe(first);
		await page.keyboard.type(second);
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: `${name}: ${set(second)}` })).toBeVisible();
	}
});

test('the view settings of a chart leave its setup to the chart', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedMeals(context.request));
	await viewSettings(page);
	const settings = page.getByRole('dialog');
	await expect(settings.getByRole('textbox', { name: 'Name' })).toBeVisible();
	await expect(settings.getByText('Horizontal axis')).toHaveCount(0);
	await expect(settings.getByText('Calculation')).toHaveCount(0);
});

test.describe('a goal in French', () => {
	test.use({ locale: 'fr-FR' });

	test('is typed and read with a comma', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedWeighIns(context.request));
		await chartSettings(page, viewWords.fr.chartSettings);
		await page
			.getByRole('button', { name: `${viewWords.fr.goal}: ${viewWords.fr.addGoal}` })
			.click();
		await page.getByRole('textbox', { name: viewWords.fr.goal }).fill('10080,5');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('chart-gap')).toHaveText(/7,6\s+en trop/u);
	});
});

/** A weight log weighed every other day until two months ago, with one long break. */
function seedOldWeighIns(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Body');
		commit(base.changes);
		const weights = createTable(
			ws,
			base.id,
			'Weigh-ins',
			[
				{ name: 'Day', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(weights.changes);
		const [day, kg] = weights.fieldIds;
		const days = Array.from({ length: 31 }, (_, n) => 120 - n * 2).filter(
			(back) => back > 100 || back < 80
		);
		commit(
			insertRows(
				ws,
				weights.id,
				days.map((back, at) => ({ [day]: ago(back), [kg]: 80 + (at % 3) }))
			).changes
		);
		const view = createView(ws, weights.id, {
			name: 'Trend',
			type: 'chart',
			config: { kind: 'line', x: day, agg: 'avg', y: kg, goal: 78 }
		});
		commit(view.changes);
		return tablePath(weights.id, view.id);
	});
}

test('an old weight log is one line, keeps its figure over an empty month and goes back to its list', async ({
	page,
	context,
	account
}) => {
	void account;
	if (onPhone()) await page.setViewportSize({ width: 320, height: 700 });
	await page.goto(await seedOldWeighIns(context.request));
	const chart = page.getByRole('img', { name: 'Average kg per Day' });
	await expect(chart).toBeVisible();
	await expect(chart.locator('[data-step="gap"]')).toHaveCount(1);
	await expect(chart.locator('[data-step="next"]')).not.toHaveCount(0);

	const period = page.getByRole('group', { name: 'Period' });
	await period.getByRole('button', { name: '1M' }).click();
	await expect(chart.locator('[data-step]')).toHaveCount(0);
	await expect(chart.locator('circle')).toHaveCount(0);
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);
	await expect(page.getByTestId('chart-gap')).toBeVisible();
	await expect(page.getByText('No data yet')).toHaveCount(0);
	await period.getByRole('button', { name: 'All' }).click();

	// The last weigh-in stands two months short of the right edge, where today is.
	const box = await chart.boundingBox();
	if (box === null) throw new Error('no chart');
	const at = { x: box.x + box.width - 14, y: box.y + box.height / 2 };
	if (onPhone()) await page.touchscreen.tap(at.x, at.y);
	else await page.mouse.click(at.x, at.y);
	const readout = page.getByTestId('chart-readout');
	const bubble = await readout.boundingBox();
	if (bubble === null) throw new Error('no bubble');
	expect(bubble.x).toBeGreaterThanOrEqual(0);
	expect(bubble.x + bubble.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

	await readout.getByRole('button', { name: 'Show rows' }).click();
	const list = page.getByRole('dialog');
	const row = list.getByRole('listitem').getByRole('button');
	await expect(row).toContainText(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d+/u);
	await expect(row).not.toContainText(/\d{4}-\d{2}-\d{2}/u);
	await row.click();
	await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Kg' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(row).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(list).toBeHidden();

	const month = period.getByRole('button', { name: '1M' });
	await month.click();
	await chartSettings(page);
	await page
		.getByRole('group', { name: 'Chart kind' })
		.getByRole('button', { name: 'Bars' })
		.click();
	await expect(page.getByRole('status')).toContainText('"Trend" changed');
	await page.keyboard.press('Escape');
	await expect(month).toHaveAttribute('aria-pressed', 'true');
});

test('a goal stays with the grouping it was set for', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedMeals(context.request));
	await chartSettings(page);
	await page.getByRole('button', { name: 'Goal: Add goal' }).click();
	await page.getByRole('textbox', { name: 'Goal' }).fill('2200');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);

	const group = async (from: string, to: string): Promise<void> => {
		await page.getByRole('button', { name: `Group dates by: ${from}` }).click();
		await (
			onPhone() ? page.getByRole('option', { name: to }) : page.getByRole('menuitem', { name: to })
		).click();
	};
	await group('day', 'Week');
	await expect(page.getByTestId('chart-goal')).toHaveCount(0);
	await expect(page.getByTestId('chart-gap')).toHaveCount(0);
	await expect(page.getByText(/^Week of /u)).toBeVisible();
	await group('week', 'Day');
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);
	await expect(page.getByTestId('chart-gap')).toBeVisible();
});

function seedExpenses(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Money');
		commit(base.changes);
		const spent = createTable(
			ws,
			base.id,
			'Spending',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Day', type: 'date' },
				{ name: 'Amount', type: 'number' },
				{ name: 'Kind', type: 'choice', choices: [{ name: 'Food', color: null }] }
			],
			() => defaultViews(names.en)
		);
		commit(spent.changes);
		const [item, day, amount, kind] = spent.fieldIds;
		commit(
			insertRows(
				ws,
				spent.id,
				[3, 2, 1].map((back) => ({
					[item]: 'Bread',
					[day]: ago(back),
					[amount]: 40,
					[kind]: 'Food'
				}))
			).changes
		);
		const broken = createView(ws, spent.id, {
			name: 'Broken',
			type: 'chart',
			config: { x: amount, agg: 'sum', y: amount }
		});
		commit(broken.changes);
		const kinds = createView(ws, spent.id, {
			name: 'By kind',
			type: 'chart',
			config: { x: kind, agg: 'sum', y: amount, goal: 100 }
		});
		commit(kinds.changes);
		return { broken: tablePath(spent.id, broken.id), kinds: tablePath(spent.id, kinds.id) };
	});
}

test('a bar chart of eleven categories names every bar', async ({ page, context, account }) => {
	void account;
	const kinds = [
		'Groceries',
		'Restaurants',
		'Transport',
		'Housing',
		'Health',
		'Leisure',
		'Clothing',
		'Travel',
		'Subscriptions',
		'Gifts',
		'Other expenses'
	];
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Money');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Spent',
			[
				{ name: 'Kind', type: 'choice', choices: kinds.map((name) => ({ name, color: null })) },
				{ name: 'Amount', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [kind, amount] = table.fieldIds;
		commit(
			insertRows(
				ws,
				table.id,
				kinds.map((name, at) => ({ [kind]: name, [amount]: at + 1 }))
			).changes
		);
		const chart = createView(ws, table.id, {
			name: 'By kind',
			type: 'chart',
			config: { x: kind, agg: 'sum', y: amount }
		});
		commit(chart.changes);
		return tablePath(table.id, chart.id);
	});
	await page.goto(path);
	const labels = page
		.getByRole('img', { name: 'Sum of amount per Kind' })
		.locator('text[transform]');
	await expect(labels).toHaveCount(onPhone() ? kinds.length : 0);
	await expect(
		page.getByRole('img', { name: 'Sum of amount per Kind' }).locator('text', { hasText: 'Gr' })
	).toHaveCount(1);
});

test('a saved axis of numbers opens on the date, and another axis keeps the sum', async ({
	page,
	context,
	account
}) => {
	void account;
	const paths = await seedExpenses(context.request);

	await page.goto(paths.kinds);
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);
	await expect(page.getByTestId('chart-gap')).toHaveCount(0);

	await page.goto(paths.broken);
	await expect(page.getByRole('img', { name: 'Sum of amount per Day' })).toBeVisible();
	await chartSettings(page);
	await page.getByRole('button', { name: 'Horizontal axis: Day' }).click();
	await (
		onPhone()
			? page.getByRole('option', { name: 'Kind' })
			: page.getByRole('menuitem', { name: 'Kind' })
	).click();
	await expect(page.getByRole('img', { name: 'Sum of amount per Kind' })).toBeVisible();
});

test('the settings of a chart stay out of sight until asked for', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedWeighIns(context.request));
	await expect(page.getByRole('img', { name: 'Average kg per Day' })).toBeVisible();
	await expect(page.getByTestId('chart-line')).toHaveCount(0);
	await chartSettings(page);
	await expect(page.getByRole('dialog', { name: 'Chart settings' })).toContainText('Average');
});

test('a filter that hides every point is said, not an empty table', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Body');
		commit(base.changes);
		const weights = createTable(
			ws,
			base.id,
			'Weigh-ins',
			[
				{ name: 'Day', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(weights.changes);
		const [day, kg] = weights.fieldIds;
		commit(insertRows(ws, weights.id, [{ [day]: ago(1), [kg]: 80 }]).changes);
		const view = createView(ws, weights.id, {
			name: 'Heavy',
			type: 'chart',
			config: { x: day, agg: 'avg', y: kg, filters: [{ field: kg, op: 'gt', value: 100 }] }
		});
		commit(view.changes);
		return tablePath(weights.id, view.id);
	});
	await page.goto(path);
	await expect(page.getByText('No row passes the filter.')).toBeVisible();
	await expect(page.getByText('No data yet')).toHaveCount(0);
});

test('a goal is set on a chart that has no row yet', async ({ page, context, account }) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Food');
		commit(base.changes);
		const meals = createTable(
			ws,
			base.id,
			'Meals',
			[
				{ name: 'Day', type: 'date' },
				{ name: 'Kcal', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(meals.changes);
		const view = createView(ws, meals.id, { name: 'Trend', type: 'chart', config: {} });
		commit(view.changes);
		return tablePath(meals.id, view.id);
	});
	await page.goto(path);
	await chartSettings(page);
	await page.getByRole('button', { name: 'Goal: Add goal' }).click();
	await page.getByRole('textbox', { name: 'Goal' }).fill('2200');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Goal: Goal 2200' })).toBeVisible();
});
