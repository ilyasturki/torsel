import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	type FieldSpec
} from '../../src/lib/core/actions.ts';
import { DELETED, type Rec, type Value } from '../../src/lib/core/model.ts';
import type { Workspace } from '../../src/lib/core/workspace.ts';
import names from '../../src/lib/i18n/names.ts';
import { expect, seed, tablePath, test } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());
const choices = (list: string[]) => list.map((name) => ({ name, color: null }));
const button = (page: Page, name: string | RegExp): Locator =>
	page.getByRole('button', { name, exact: typeof name === 'string' });
const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name });
const line = (page: Page, number: number): Locator =>
	page.getByTestId('entry-line').nth(number - 1);

/** The table's live rows as the server holds them, the past days left out. */
async function logged(context: BrowserContext, table: string): Promise<Rec['data'][]> {
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await response.json()) as { records: Rec[] };
	return records
		.filter((rec) => rec.kind === 'row' && rec.parent === table && !rec.data[DELETED])
		.map((rec) => rec.data)
		.filter((data) => !Object.values(data).some((value) => String(value).startsWith('2026-01')));
}

function filled(
	ws: Workspace,
	commit: (changes: ReturnType<typeof createBase>['changes']) => void,
	base: string,
	name: string,
	fields: FieldSpec[],
	rows: Value[][]
) {
	const made = createTable(ws, base, name, fields, () => defaultViews(names.en));
	commit(made.changes);
	commit(
		insertRows(
			ws,
			made.id,
			rows.map((row) => Object.fromEntries(row.map((value, at) => [made.fieldIds[at], value])))
		).changes
	);
	return made;
}

/** Four planned sets of a lift, logged with or without a column numbering them. */
function seedLifts(
	request: APIRequestContext,
	numbered: boolean,
	past = [
		[1, 2, 3, 4],
		[1, 2, 3, 4]
	]
) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const plan = filled(
			ws,
			commit,
			base.id,
			'Plan',
			[
				{ name: 'Lift', type: 'text' },
				{ name: 'Sets', type: 'number' }
			],
			[
				['Row', 4],
				['Curl', 2]
			]
		);
		const log = filled(
			ws,
			commit,
			base.id,
			'Log',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Lift', type: 'choice', choices: choices(['Row', 'Curl']) },
				{ name: 'Kg', type: 'number' },
				...(numbered ? [{ name: 'Set', type: 'number' } as const] : [])
			],
			past.flatMap((sets, day) =>
				sets.map((set) => [`2026-01-0${day + 4}`, 'Row', 40 + set, ...(numbered ? [set] : [])])
			)
		);
		const [, lift, kg, set] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Session',
			type: 'entry',
			config: {
				fields: [lift, kg, ...(numbered ? [set] : [])],
				source: { field: lift, table: plan.id, name: plan.fieldIds[0], count: plan.fieldIds[1] }
			}
		});
		commit(entry.changes);
		return { path: tablePath(log.id, entry.id), table: log.id, kg, set };
	});
}

test('sets logged out of order each stand on the line tapped, also after a reload', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seedLifts(context.request, true);
	const kept = async () =>
		(await logged(context, seeded.table))
			.map((data) => `${data[seeded.set!]}:${data[seeded.kg]}`)
			.sort();
	await page.goto(seeded.path);
	await expect(page.getByTestId('entry-line')).toHaveCount(4);

	await press(line(page, 2));
	await box(page, 'Kg').fill('52');
	await press(button(page, 'Add set 2'));
	await expect.poll(kept).toEqual(['2:52']);
	await expect(button(page, 'Add set 1')).toBeVisible();

	await press(line(page, 3));
	await box(page, 'Kg').fill('63');
	await press(line(page, 1));
	await expect(box(page, 'Kg')).toHaveValue('41');
	await box(page, 'Kg').fill('51');
	await press(line(page, 3));
	await expect(box(page, 'Kg')).toHaveValue('63');
	await press(button(page, 'Add set 3'));
	await expect(box(page, 'Kg')).toHaveValue('51');
	await press(button(page, 'Add set 1'));
	await expect.poll(kept).toEqual(['1:51', '2:52', '3:63']);

	await press(button(page, 'Set 5'));
	await box(page, 'Kg').fill('35');
	await press(button(page, 'Add set 5'));
	await expect.poll(kept).toEqual(['1:51', '2:52', '3:63', '5:35']);

	await press(line(page, 2));
	await box(page, 'Kg').fill('55');
	await press(button(page, 'Correct set 2'));
	await expect.poll(kept).toEqual(['1:51', '2:55', '3:63', '5:35']);

	await press(line(page, 1));
	await press(button(page, 'Remove'));
	await expect.poll(kept).toEqual(['2:55', '3:63', '5:35']);

	await page.reload();
	await expect(page.getByTestId('entry-line')).toHaveCount(5);
	await expect(line(page, 1)).not.toContainText('51');
	await expect(line(page, 2)).toContainText('55');
	await expect(line(page, 3)).toContainText('63');
	await expect(line(page, 5)).toContainText('35');
	await press(button(page, 'Add set 1'));
	await expect.poll(async () => (await kept()).length).toBe(4);
	await expect(line(page, 1).getByRole('img', { name: 'Logged' })).toBeVisible();
});

test('a set skipped on a past day leaves the numbers as set numbers', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seedLifts(context.request, true, [
		[1, 2, 3, 4],
		[2, 3, 4]
	]);
	await page.goto(seeded.path);
	await press(line(page, 2));
	await box(page, 'Kg').fill('52');
	await press(button(page, 'Add set 2'));
	await expect
		.poll(async () => (await logged(context, seeded.table)).map((data) => data[seeded.set!]))
		.toEqual([2]);

	await page.reload();
	await expect(page.getByTestId('entry-line')).toHaveCount(4);
	await expect(line(page, 2)).toContainText('52');
	await expect(line(page, 1)).not.toContainText('52');
	// A number that is not the set's is read with the weight: « 42 × 2 ».
	await expect(page.getByTestId('entry-line').filter({ hasText: '×' })).toHaveCount(0);
	await expect(box(page, 'Set')).toHaveCount(0);
	await expect(button(page, 'Add set 1')).toBeVisible();
});

test('with no column numbering them, a set stays on the line it was added under', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seedLifts(context.request, false);
	await page.goto(seeded.path);
	await press(line(page, 3));
	await box(page, 'Kg').fill('63');
	await press(button(page, 'Add set 3'));
	await expect(button(page, 'Add set 1')).toBeVisible();
	await expect(line(page, 3)).toContainText('63');
	await expect.poll(async () => (await logged(context, seeded.table)).length).toBe(1);

	await page.reload();
	await expect(line(page, 3)).toContainText('63');
	await expect(line(page, 1)).not.toContainText('63');
	await expect(button(page, 'Add set 1')).toBeVisible();
});

test('the last set names what comes next, the last of all the way out', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seedLifts(context.request, true);
	await page.goto(seeded.path);
	for (const set of [1, 2, 3, 4]) await press(button(page, `Add set ${set}`));
	await press(button(page, 'Curl'));
	await box(page, 'Kg').fill('20');
	for (const set of [1, 2]) await press(button(page, `Add set ${set}`));
	await expect(button(page, 'Done')).toBeVisible();
	await expect(box(page, 'Kg')).toHaveCount(0);
});

test('reps that run down are not taken for a set number, and are written as they were', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const plan = filled(
			ws,
			commit,
			base.id,
			'Plan',
			[
				{ name: 'Lift', type: 'text' },
				{ name: 'Sets', type: 'number' }
			],
			[['Row', 4]]
		);
		const log = filled(
			ws,
			commit,
			base.id,
			'Log',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Lift', type: 'choice', choices: choices(['Row']) },
				{ name: 'Kg', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			[4, 5, 6].flatMap((day) =>
				[
					[60, 5],
					[70, 3],
					[80, 1]
				].map(([kg, reps]) => [`2026-01-0${day}`, 'Row', kg, reps])
			)
		);
		const [, lift, kg, reps] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Session',
			type: 'entry',
			config: {
				fields: [lift, kg, reps],
				source: { field: lift, table: plan.id, name: plan.fieldIds[0], count: plan.fieldIds[1] }
			}
		});
		commit(entry.changes);
		return { path: tablePath(log.id, entry.id), table: log.id, kg, reps };
	});

	await page.goto(seeded.path);
	await box(page, 'Kg').fill('65');
	await expect(box(page, 'Reps')).toBeVisible();
	await press(button(page, /^Add/u));
	await expect
		.poll(async () =>
			(await logged(context, seeded.table)).map((data) => [data[seeded.kg], data[seeded.reps!]])
		)
		.toEqual([[65, 5]]);
});

/** Last day's rounds are the plan, and no column numbers a stop's crates. */
function seedPlan(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Life');
		commit(base.changes);
		const made = filled(
			ws,
			commit,
			base.id,
			'Rounds',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Tour', type: 'choice', choices: choices(['North']) },
				{ name: 'Stop', type: 'choice', choices: choices(['Farm']) },
				{ name: 'Crates', type: 'number' }
			],
			[11, 21, 31].map((crates) => ['2026-01-05', 'North', 'Farm', crates])
		);
		const [, tour, stop, crates] = made.fieldIds;
		const entry = createView(ws, made.id, {
			name: 'Round',
			type: 'entry',
			config: { match: [tour, stop] }
		});
		commit(entry.changes);
		return { path: tablePath(made.id, entry.id), table: made.id, crates };
	});
}

test('a plan with no numbered column files under the line tapped', async ({
	page,
	context,
	account
}) => {
	void account;
	const seeded = await seedPlan(context.request);
	await page.goto(seeded.path);
	const planned = page.getByRole('group', { name: 'Last time' }).locator('button[aria-pressed]');
	const today = (number: number) => planned.nth(number - 1);

	await box(page, 'Crates').fill('12');
	await press(planned.nth(1));
	await expect(box(page, 'Crates')).toHaveValue('21');
	await box(page, 'Crates').fill('22');
	await press(planned.nth(0));
	await expect(box(page, 'Crates')).toHaveValue('12');
	await press(planned.nth(1));
	await expect(box(page, 'Crates')).toHaveValue('22');
	await press(button(page, 'Add'));
	await expect(today(2)).toContainText('22');
	await expect(today(1)).not.toContainText('22');
	await expect(box(page, 'Crates')).toHaveValue('12');
	await expect.poll(async () => (await logged(context, seeded.table)).length).toBe(1);

	await page.reload();
	await expect(today(2)).toContainText('22');
	await expect(today(1)).not.toContainText('22');
});

/** A long log opened on its grid, with a form display or none. */
function seedLong(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const table = filled(
			ws,
			commit,
			base.id,
			'Chores',
			[
				{ name: 'Chore', type: 'text' },
				{ name: 'Minutes', type: 'number' }
			],
			Array.from({ length: 80 }, (_, at) => [`Dishes ${at}`, 10])
		);
		return { path: tablePath(table.id), table: table.id };
	});
}

test('on a computer, Add opens the form beside the table, which shows the row', async ({
	page,
	context,
	account
}) => {
	test.skip(onPhone(), 'a phone takes the whole screen');
	void account;
	const seeded = await seedLong(context.request);
	await page.goto(seeded.path);
	const bar = page.getByRole('banner').getByRole('button', { name: 'Add', exact: true });
	const form = page.getByRole('group', { name: 'New row' });
	const grid = page.getByRole('grid');
	const width = async () => (await grid.boundingBox())!.width;
	const wide = await width();

	await bar.click();
	await expect(bar).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(width).toBeLessThan(wide - 400);
	await expect(form.getByRole('combobox', { name: 'Chore' })).toBeFocused();
	await page.keyboard.type('Laundry');
	await form.getByRole('textbox', { name: 'Minutes' }).fill('45');
	await form.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(grid.getByText('Laundry')).toBeInViewport();
	await expect(form.getByRole('combobox', { name: 'Chore' })).toHaveValue('');

	await page.keyboard.press('Escape');
	await expect(form).toHaveCount(0);
	await expect.poll(width).toBe(wide);
	await bar.click();
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(form).toHaveCount(0);
	await expect.poll(async () => (await logged(context, seeded.table)).length).toBe(81);

	await grid.getByText('New row').click();
	await expect(form).toHaveCount(0);
});
