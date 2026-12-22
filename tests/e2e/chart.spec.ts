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
import { expect, newView, seed, tablePath, test, undo, viewSettings } from './harness.ts';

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
	await expect(chart).toContainText('Oct 26');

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
		await expect(chart).toContainText('26 oct.');
		await expect(chart).toContainText(/10\s088/u);

		await pointAt(page, chart, 0.03);
		await expect(page.getByTestId('chart-readout')).toContainText(/10\s088,4/u);
	});

	test('a chart reads its settings as a French sentence', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedWeighIns(context.request));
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
	await newView(page, 'Chart');
	const chart = page.getByRole('img', { name: 'Average kg per Day' });
	await expect(chart.locator('[data-step]')).toHaveCount(2);
	await expect(page.getByTestId('chart-line')).toHaveText(
		/^Average\s*of\s*Kg\s*by\s*Day\s*per\s*day\s*$/u
	);

	if (onPhone()) {
		await expect(page.getByRole('dialog')).toHaveCount(0);
	} else {
		await expect(page.getByRole('menuitem', { name: 'Average' })).toBeVisible();
		await page.keyboard.press('Escape');
	}

	await page
		.getByRole('group', { name: 'Chart kind' })
		.getByRole('button', { name: 'Bars' })
		.click();
	await expect(chart.locator('[data-step]')).toHaveCount(0);
	await expect(page.getByRole('status')).toContainText('View "Chart" changed');
	await undo(page);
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
	const chart = page.getByRole('img', { name: 'Total kcal per Day' });
	await expect(chart).toBeVisible();

	// Four days of meals over eighty: the bars stand by date, not side by side.
	const xs = await chart
		.locator('rect')
		.evaluateAll((bars) => bars.map((bar) => Number(bar.getAttribute('x'))));
	expect(xs).toHaveLength(4);
	expect(xs[1] - xs[0]).toBeGreaterThan((xs[3] - xs[2]) * 20);

	await page.getByRole('button', { name: 'Goal: Add goal' }).click();
	await page.getByRole('textbox', { name: 'Goal' }).fill('abc');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('alert')).toHaveText('Not a number');
	await page.getByRole('textbox', { name: 'Goal' }).fill('2,200');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('chart-goal')).toHaveCount(1);
	await expect(page.getByTestId('chart-gap')).toHaveText('2200 left');
	await expect(page.getByRole('button', { name: 'Goal: Goal 2200' })).toBeVisible();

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
	const chart = page.getByRole('img', { name: 'Total kcal per Day' });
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
		await page
			.getByRole('button', { name: `${viewWords.fr.goal}: ${viewWords.fr.addGoal}` })
			.click();
		await page.getByRole('textbox', { name: viewWords.fr.goal }).fill('10080,5');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('chart-gap')).toHaveText(/7,6\s+en trop/u);
	});
});
