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
import type { Value, ViewConfig } from '../../src/lib/core/model.ts';
import {
	expect,
	openAsk as tapAsk,
	script,
	seed,
	tableMenu,
	tablePath,
	test,
	undo,
	cell,
	gridOnly,
	openColumnMenu
} from './harness.ts';

function seedSets(
	request: APIRequestContext,
	config: (fields: string[]) => ViewConfig = () => ({})
) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number' },
				{ name: 'RPE', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [exercise, reps, kg, rpe] = table.fieldIds;
		const rows = insertRows(ws, table.id, [
			{ [exercise]: 'Bench', [reps]: 8, [kg]: 80, [rpe]: 8 },
			{ [exercise]: 'Squat', [reps]: 5, [kg]: 100, [rpe]: 9 },
			{ [exercise]: 'Bench', [reps]: 6, [kg]: 85, [rpe]: 9.5 },
			{ [exercise]: 'Dips', [reps]: 10, [kg]: 0, [rpe]: 7 }
		]);
		commit(rows.changes);
		const grid = ws.views(table.id).find((view) => view.type === 'grid');
		if (grid !== undefined) {
			commit(updateRecord(ws, grid.id, { config: config(table.fieldIds) as Value }));
		}
		return { base: base.id, table: table.id, rows: rows.ids, fields: table.fieldIds };
	});
}

const daysAgo = (days: number): string =>
	new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

function seedDays(request: APIRequestContext, config: (day: string) => ViewConfig = () => ({})) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Log');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Weights',
			[
				{ name: 'Note', type: 'text' },
				{ name: 'Day', type: 'date' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [note, day] = table.fieldIds;
		commit(
			insertRows(
				ws,
				table.id,
				[0, 2, 10, 40].map((ago) => ({ [note]: `${ago} ago`, [day]: daysAgo(ago) }))
			).changes
		);
		const grid = ws.views(table.id).find((view) => view.type === 'grid');
		if (grid !== undefined) {
			commit(updateRecord(ws, grid.id, { config: config(day) as Value }));
		}
		return { table: table.id };
	});
}

/** Whether the toast and a field share no pixel. */
async function toastClear(page: Page, field: Locator): Promise<boolean> {
	const toast = await page
		.getByRole('status')
		.getByText('Filter changed')
		.locator('..')
		.boundingBox();
	const box = await field.boundingBox();
	if (toast === null || box === null) return false;
	return (
		toast.y >= box.y + box.height ||
		toast.y + toast.height <= box.y ||
		toast.x >= box.x + box.width ||
		toast.x + toast.width <= box.x
	);
}

const said = (page: Page, rules: string | RegExp): Locator =>
	page.getByRole('button', { name: rules });
const panel = (page: Page): Locator => page.locator('aside[aria-label="Ask"]');
const thread = (page: Page): Locator => page.getByTestId('thread');
const isPhone = (): boolean => test.info().project.name === 'phone';

async function ask(page: Page, text: string): Promise<void> {
	if (!(await panel(page).isVisible())) await tapAsk(page);
	await page.getByPlaceholder('Ask about your tables').fill(text);
	await panel(page).getByRole('button', { name: 'Send', exact: true }).click();
}

async function seeTable(page: Page): Promise<void> {
	if (isPhone() && (await panel(page).isVisible())) {
		await panel(page).getByRole('button', { name: 'Close' }).click();
	}
}

test('the assistant filters a grid and sets a colour rule, both undone from its card', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedSets(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_view',
					name: 'update_view',
					input: {
						base: 'Gym',
						table: 'Sets',
						view: 'Grid',
						config: {
							filters: [
								{ field: 'Exercise', op: 'is', value: 'bench' },
								{ field: 'Kg', op: 'gte', value: 80 }
							],
							colors: [{ when: { field: 'RPE', op: 'gte', value: 9.5 }, color: 'red' }]
						}
					}
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} only heavy bench, red when RPE hits 9.5`);

	await expect(thread(page).getByText('Done.')).toBeVisible();
	const card = thread(page).getByTestId('change');
	await expect(card).toContainText('Exercise is bench, Kg is at least 80');
	await expect(card).toContainText('RPE is at least 9.5: Red');

	await seeTable(page);
	await expect(said(page, /, 2 of 4$/u)).toBeVisible();
	await expect(cell(page, 'Squat')).toHaveCount(0);
	await expect(cell(page, '85')).toBeVisible();
	// Only the grid names the colour it paints a row.
	if (!isPhone()) {
		await expect(page.locator('tr[data-color="red"]')).toHaveCount(1);
		await expect(page.locator('tr[data-color="red"]')).toContainText('85');
	}

	if (isPhone()) await tapAsk(page);
	await card.getByRole('button', { name: 'Undo' }).click();
	await seeTable(page);
	await expect(cell(page, 'Squat')).toBeVisible();
});

function seedLog(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Log',
			[
				{ name: 'Day', type: 'date' },
				{
					name: 'Exercise',
					type: 'choice',
					choices: [
						{ name: 'bench press', color: 'blue' },
						{ name: 'squat', color: 'green' }
					]
				},
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [day, exercise, kg] = table.fieldIds;
		commit(
			insertRows(ws, table.id, [
				{ [day]: '2026-10-26', [exercise]: 'bench press', [kg]: 80 },
				{ [day]: '2026-10-26', [exercise]: 'squat', [kg]: 140 },
				{ [day]: '2026-10-28', [exercise]: 'bench press', [kg]: 82.5 },
				{ [day]: '2026-10-28', [exercise]: 'squat', [kg]: 145 }
			]).changes
		);
		const bench = [{ field: exercise, op: 'any-of' as const, value: ['bench press'] }];
		const chart = createView(ws, table.id, {
			name: 'Bench',
			type: 'chart',
			config: { kind: 'line', x: day, agg: 'max', y: kg, filters: bench }
		});
		commit(chart.changes);
		const list = createView(ws, table.id, {
			name: 'Bench list',
			type: 'list',
			config: { title: exercise, show: [kg], filters: bench }
		});
		commit(list.changes);
		return { chart: tablePath(table.id, chart.id), list: tablePath(table.id, list.id) };
	});
}

test('a chart and a list show only the rows their filters keep', async ({
	page,
	context,
	account
}) => {
	void account;
	const { chart, list } = await seedLog(context.request);
	await page.goto(chart);
	const plot = page.getByRole('img', { name: 'Highest kg per Day' });
	await expect(plot).toBeVisible();
	await expect(plot).toContainText('82');
	await expect(plot).not.toContainText('140');

	await page.goto(list);
	await expect(page.getByText('82.5')).toBeVisible();
	await expect(page.getByText('145')).toHaveCount(0);
	await expect(page.getByText('squat')).toHaveCount(0);
});

test('a column totals the shown rows from its menu, and the totals row takes it back', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedSets(context.request);
	await page.goto(tablePath(table));
	const grid = page.getByRole('grid');
	const sum = page.getByRole('button', { name: /^Sum of Kg/u });
	await expect(cell(page, 'Squat')).toBeVisible();
	await expect(isPhone() ? sum : grid.locator('tfoot')).toHaveCount(0);

	await openColumnMenu(page, 'Kg');
	if (isPhone()) {
		await expect(page.getByRole('dialog').getByText('Calculate', { exact: true })).toBeVisible();
		await page.getByRole('combobox', { name: 'Calculate' }).click();
		await page.getByRole('option', { name: 'Sum' }).click();
	} else {
		await page.getByRole('menuitem', { name: 'Calculate' }).click();
		await page.getByRole('menuitem', { name: 'Sum' }).click();
	}
	const total = isPhone() ? sum : grid.locator('[data-total="Kg"]');
	await expect(total).toHaveText(/265/u);
	if (!isPhone()) await expect(total).toHaveAttribute('title', 'Sum of Kg');
	if (isPhone()) await page.keyboard.press('Escape');

	await openColumnMenu(page, 'Exercise');
	await page.getByRole('textbox', { name: 'Filter Exercise' }).fill('bench');
	await page.keyboard.press('Enter');
	await expect(total).toHaveText(/165/u);

	await total.click();
	if (isPhone()) {
		await page.getByRole('combobox', { name: 'Calculate' }).click();
		await page.getByRole('option', { name: 'None' }).click();
	} else {
		await page.getByRole('menuitem', { name: 'None' }).click();
	}
	await expect(isPhone() ? sum : grid.locator('tfoot')).toHaveCount(0);
});

test('the last row stays above the totals row when the keyboard reaches it', async ({
	page,
	context,
	account
}) => {
	gridOnly();
	void account;
	const { table } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const made = createTable(ws, base.id, 'Long', [{ name: 'Reps', type: 'number' }], () =>
			defaultViews(names.en)
		);
		commit(made.changes);
		const [reps] = made.fieldIds;
		commit(
			insertRows(
				ws,
				made.id,
				Array.from({ length: 60 }, (_, at) => ({ [reps]: at + 1 }))
			).changes
		);
		const grid = ws.views(made.id).find((view) => view.type === 'grid');
		if (grid !== undefined) {
			commit(updateRecord(ws, grid.id, { config: { totals: { [reps]: 'sum' } } }));
		}
		return { table: made.id };
	});
	await page.goto(tablePath(table));
	const grid = page.getByRole('grid');
	await expect(grid.locator('[data-total="Reps"]')).toContainText('1830');

	await grid.locator('td[data-r="0"][data-c="0"]').click();
	await page.keyboard.press('ControlOrMeta+End');
	const last = grid.locator('td[data-r="59"][data-c="0"]');
	await expect(last).toHaveText('60');
	const cell = await last.boundingBox();
	const foot = await grid.locator('tfoot').boundingBox();
	expect(cell !== null && foot !== null && cell.y + cell.height <= foot.y + 1).toBe(true);
});

async function openRules(page: Page, name: string): Promise<Locator> {
	await tableMenu(page, name);
	return page.getByRole('dialog', { name });
}

async function pick(scope: Locator, label: string, option: string): Promise<void> {
	await scope.getByRole('combobox', { name: label }).click();
	await scope.page().getByRole('option', { name: option, exact: true }).click();
}

test('the header filters the grid by several typed conditions and colours its rows', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedSets(context.request);
	await page.goto(tablePath(table));
	const grid = page.getByRole('grid');
	await expect(cell(page, 'Squat')).toBeVisible();

	let editor = await openRules(page, 'Filter');
	await editor.getByRole('button', { name: 'Add condition' }).click();
	const first = editor.locator('[data-condition]').first();
	// A condition with no value is not the view's yet: nothing written, nothing said.
	await expect(first).toBeVisible();
	await expect(page.getByRole('status').getByRole('button', { name: 'Undo' })).toHaveCount(0);
	await first.getByRole('textbox', { name: 'Value' }).fill('bench');
	await first.getByRole('textbox', { name: 'Value' }).press('Enter');
	await expect(said(page, /, 2 of 4$/u)).toBeVisible();
	await expect
		.poll(() => toastClear(page, first.getByRole('textbox', { name: 'Value' })))
		.toBe(true);

	await editor.getByRole('button', { name: 'Add condition' }).click();
	const second = editor.locator('[data-condition]').nth(1);
	await pick(second, 'Field', 'Kg');
	await pick(second, 'Condition', 'is more than');
	await second.getByRole('textbox', { name: 'Value' }).fill('80');
	await second.getByRole('textbox', { name: 'Value' }).press('Enter');
	await expect(said(page, /, 1 of 4$/u)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Filter' })).toHaveCount(0);
	if (!isPhone()) await expect(page.getByRole('button', { name: 'Filter (2)' })).toBeVisible();

	editor = await openRules(page, 'Colours');
	await editor.getByRole('button', { name: 'Add rule' }).click();
	const rule = editor.locator('[data-condition]').first();
	await pick(rule, 'Field', 'RPE');
	await pick(rule, 'Condition', 'is at least');
	await rule.getByRole('textbox', { name: 'Value' }).fill('9.5');
	await rule.getByRole('textbox', { name: 'Value' }).press('Enter');
	await page.keyboard.press('Escape');
	if (!isPhone()) {
		await expect(grid.locator('tr[data-color="red"]')).toHaveCount(1);
		await expect(grid.locator('tr[data-color="red"]')).toContainText('85');

		await undo(page);
		await expect(grid.locator('tr[data-color="red"]')).toHaveCount(0);
	}
});

test('a custom formula filters by any expression, and a refused one says why', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedSets(context.request);
	await page.goto(tablePath(table));
	await expect(cell(page, 'Squat')).toBeVisible();

	const editor = await openRules(page, 'Filter');
	await editor.getByRole('button', { name: 'Add condition' }).click();
	const row = editor.locator('[data-condition]').first();
	await pick(row, 'Field', 'Custom formula');
	const formula = row.getByRole('textbox', { name: 'Custom formula' });
	await formula.fill('nope("Kg")');
	await formula.press('Enter');
	await expect(row.getByRole('alert')).toContainText('no such function');

	await formula.fill('"Kg" * "Reps" > 600');
	await formula.press('Enter');
	await expect(row.getByRole('alert')).toHaveCount(0);
	await expect(said(page, /, 1 of 4$/u)).toBeVisible();
});

test('a date filter takes the last so many days, weeks or months', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedDays(context.request);
	await page.goto(tablePath(table));
	await expect(cell(page, '40 ago')).toBeVisible();

	const editor = await openRules(page, 'Filter');
	await editor.getByRole('button', { name: 'Add condition' }).click();
	const row = editor.locator('[data-condition]').first();
	await pick(row, 'Field', 'Day');
	await pick(row, 'Value', 'the past…');
	await expect(said(page, 'Day is the past 7 days, 2 of 4')).toBeVisible();

	const [around, unit] = await Promise.all(
		[row, row.getByRole('combobox', { name: 'Unit' })].map((part) => part.boundingBox())
	);
	expect(unit!.x + unit!.width, 'the unit stays in its row').toBeLessThanOrEqual(
		around!.x + around!.width
	);

	const count = row.getByRole('textbox', { name: 'How many' });
	await count.fill('2');
	await count.press('Enter');
	await pick(row, 'Unit', 'weeks');
	await expect(said(page, 'Day is the past 2 weeks, 3 of 4')).toBeVisible();
	await count.fill('none');
	await count.press('Enter');
	await expect(count).toHaveValue('2');
	await pick(row, 'Unit', 'months');
	await expect(said(page, 'Day is the past 2 months, 4 of 4')).toBeVisible();

	await page.reload();
	await expect(said(page, 'Day is the past 2 months, 4 of 4')).toBeVisible();
});

test('a list shows its filter in the header, where it is cleared', async ({
	page,
	context,
	account
}) => {
	void account;
	const { list } = await seedLog(context.request);
	await page.goto(list);
	await expect(page.getByText('82.5')).toBeVisible();
	await expect(page.getByText('145')).toHaveCount(0);

	const editor = await openRules(page, 'Filter');
	await expect(editor.locator('[data-condition]')).toHaveCount(1);
	await editor.getByRole('button', { name: 'Remove condition' }).click();
	await expect(editor.locator('[data-condition]')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page.getByText('145')).toBeVisible();
});

test.describe('in French', () => {
	test.use({ locale: 'fr-FR' });

	test('the filter line and the totals read in French, numbers in its own forms', async ({
		page,
		context,
		account
	}) => {
		gridOnly();
		void account;
		const { table } = await seedSets(context.request, ([exercise, , kg]) => ({
			filters: [
				{ field: exercise, op: 'contains', value: 'ench' },
				{ field: kg, op: 'gte', value: 80 }
			],
			totals: { [kg]: 'avg' }
		}));
		await page.goto(tablePath(table));
		await expect(
			said(page, 'Exercise contient « ench », Kg vaut au moins 80, 2 sur 4')
		).toBeVisible();
		const total = page.getByRole('grid').locator('[data-total="Kg"]');
		await expect(total).toHaveText(/82,5/u);
		await expect(total).toHaveAttribute('title', 'Moyenne de Kg');

		const editor = await openRules(page, 'Couleurs');
		await editor.getByRole('button', { name: 'Ajouter une règle' }).click();
		const rule = editor.locator('[data-condition]').first();
		await pick(rule, 'Champ', 'RPE');
		await pick(rule, 'Condition', 'vaut au moins');
		await rule.getByRole('textbox', { name: 'Valeur' }).fill('9,5');
		await rule.getByRole('textbox', { name: 'Valeur' }).press('Enter');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('grid').locator('tr[data-color="red"]')).toHaveCount(1);
	});

	test('a filter on the last days reads in French', async ({ page, context, account }) => {
		void account;
		const { table } = await seedDays(context.request, (day) => ({
			filters: [{ field: day, op: 'is', value: 'past-3-days' }]
		}));
		await page.goto(tablePath(table));
		await expect(said(page, 'Day est les 3 derniers jours, 2 sur 4')).toBeVisible();
	});
});

test('the filter chip opens its panel on screen after a trip through home', async ({
	page,
	context,
	account,
	isMobile
}) => {
	test.skip(isMobile, 'a phone opens the filter in a sheet');
	void account;
	const { table } = await seedSets(context.request);
	await page.goto(tablePath(table));
	await expect(page.getByRole('grid').getByRole('gridcell', { name: 'Squat' })).toBeVisible();
	const editor = await openRules(page, 'Filter');
	await editor.getByRole('button', { name: 'Add condition' }).click();
	const row = editor.locator('[data-condition]').first();
	await pick(row, 'Field', 'Custom formula');
	const formula = row.getByRole('textbox', { name: 'Custom formula' });
	await formula.fill('1');
	await formula.press('Enter');
	await page.keyboard.press('Escape');
	await page.getByRole('link', { name: 'All tables' }).click();
	await page.locator('main a[data-home-row]').click();
	await page.getByRole('button', { name: /^Filter \(1\)/u }).click();
	await expect(page.getByRole('dialog', { name: 'Filter' })).toBeInViewport();
});
