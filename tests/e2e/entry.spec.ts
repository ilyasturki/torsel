import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import type { ViewConfig } from '../../src/lib/core/model.ts';
import { expect, seed, tablePath, test, viewSettings } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());

/** Two sessions, push on Oct 30 and legs on Oct 31, logged in an Entry keyed by session then exercise. */
function seedSessions(request: APIRequestContext, keys: 'two' | 'one' | 'none' = 'two') {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const choices = (names: string[]) => names.map((name) => ({ name, color: null }));
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Session', type: 'choice', choices: choices(['push', 'legs']) },
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'choice', choices: choices(['bench', 'dips', 'squat']) },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number', step: 2.5 }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [session, date, exercise, reps, kg] = sets.fieldIds;
		const set = (day: string, name: string, lift: string, count: number, load: number) => ({
			[session]: name,
			[date]: day,
			[exercise]: lift,
			[reps]: count,
			[kg]: load
		});
		commit(
			insertRows(ws, sets.id, [
				set('2026-10-30', 'push', 'bench', 8, 60),
				set('2026-10-30', 'push', 'bench', 6, 65),
				set('2026-10-30', 'push', 'dips', 10, 0),
				set('2026-10-31', 'legs', 'squat', 5, 100),
				...(keys === 'none'
					? [set('2026-10-28', 'legs', 'squat', 5, 95), set('2026-10-28', 'legs', 'squat', 5, 95)]
					: [])
			]).changes
		);
		const entry = createView(ws, sets.id, {
			name: 'Log',
			type: 'entry',
			config: keys === 'none' ? {} : { match: keys === 'one' ? [exercise] : [session, exercise] }
		});
		commit(entry.changes);
		return tablePath(sets.id, entry.id);
	});
}

const plan = (page: Page): Locator => page.getByRole('group', { name: 'Last time' });

test('with one key, the history is narrowed only once a key is picked, and says to what', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSessions(context.request, 'one'));
	const history = plan(page);
	const filter = page.getByTestId('entry-filter');
	const rows = history.getByRole('listitem');

	await expect(rows).toHaveCount(4);
	await expect(filter).toHaveCount(0);
	await press(page.getByRole('button', { name: 'bench', exact: true }));
	await expect(filter).toContainText('Exercise');
	await expect(filter).toContainText('bench');
	await expect(rows).toHaveCount(2);
	for (const head of ['Date', 'Reps', 'Kg']) {
		await expect(history.getByText(head, { exact: true })).toBeVisible();
	}
	await expect(rows.first()).toContainText('Oct 30');

	await press(filter.getByRole('button', { name: 'Show all' }));
	await expect(rows).toHaveCount(4);
	await expect(filter).toHaveCount(0);
});

test('a log of sessions opens in the plan by itself', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedSessions(context.request, 'none'));
	await expect(page.getByRole('button', { name: 'legs', pressed: true })).toBeVisible();
	await expect(plan(page).getByRole('button', { pressed: true })).toContainText('5');
	await expect(page.getByTestId('entry-filter')).toHaveCount(0);
});

test('Entry repeats the last session, set by set, and moves to the next', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSessions(context.request));
	const reps = page.getByRole('textbox', { name: 'Reps' });
	const kg = page.getByRole('textbox', { name: 'Kg' });
	const logSet = page.getByRole('button', { name: 'Log set' });

	await expect(page.getByRole('button', { name: 'legs', pressed: true })).toBeVisible();
	await expect(plan(page).getByRole('button', { pressed: true })).toContainText('5');
	await press(page.getByRole('button', { name: 'push', exact: true }));

	const lines = plan(page).getByRole('button', { name: /^(Logged )?\d/u });
	await expect(lines).toHaveCount(3);
	await expect(lines.nth(0)).toHaveAttribute('aria-pressed', 'true');
	await expect(reps).toHaveValue('8');
	await expect(kg).toHaveValue('60');
	await expect(page.getByText('Oct 30').last()).toBeVisible();
	if (onPhone()) await expect(kg).toHaveCSS('font-size', /^(1[7-9]|[2-9]\d)(\.\d+)?px$/u);

	await press(logSet);
	await expect(page.getByText('5 rows')).toBeVisible();
	await expect(lines.nth(0)).toHaveAccessibleName(/^Logged/u);
	await expect(lines.nth(1)).toHaveAttribute('aria-pressed', 'true');
	await expect(reps).toHaveValue('6');
	await expect(kg).toHaveValue('65');

	await press(page.getByRole('button', { name: 'Kg plus' }));
	await expect(kg).toHaveValue('67.5');
	await press(logSet);
	await expect(page.getByText('6 rows')).toBeVisible();
	await expect(lines.nth(1)).toContainText('67.5');
	await expect(lines.nth(2)).toHaveAttribute('aria-pressed', 'true');
	await expect(reps).toHaveValue('10');

	await press(logSet);
	await expect(page.getByText('7 rows')).toBeVisible();
	await expect(plan(page).getByRole('button', { name: 'Pick another Exercise' })).toBeVisible();
	// Past the plan the exercise stays, and the last numbers are only hinted.
	await expect(page.getByRole('button', { name: 'dips', pressed: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Today: 10 × 0' })).toBeVisible();
	await expect(reps).toHaveValue('');
	await expect(reps).toHaveAttribute('placeholder', '10');
	await expect(logSet).toBeDisabled();

	// The unavailable button says why, and one tap takes the grey numbers as they are.
	// Retried: a tap right after a log counts as the second of a double tap.
	await expect(async () => {
		await (onPhone() ? logSet.tap : logSet.click).call(logSet, { force: true, timeout: 500 });
		await expect(page.getByRole('button', { name: 'Missing: Reps, Kg' })).toBeDisabled({
			timeout: 500
		});
	}).toPass();
	await expect(page.getByText('7 rows')).toBeVisible();
	await press(page.getByRole('button', { name: 'Reuse' }));
	await expect(reps).toHaveValue('10');
	await expect(kg).toHaveValue('0');
	await expect(page.getByRole('button', { name: 'Reuse' })).toHaveCount(0);
	await expect(logSet).toBeEnabled();

	if (!onPhone()) {
		await expect(lines.nth(1)).toContainText(/65.*67\.5/u);
	}
});

test('a long number shows whole in its stepper', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedSessions(context.request));
	const kg = page.getByRole('textbox', { name: 'Kg' });
	for (const typed of ['102,5', '1 234,5']) {
		await kg.fill(typed);
		await expect
			.poll(() => kg.evaluate((box) => box.scrollWidth - box.clientWidth))
			.toBeLessThanOrEqual(0);
	}
});

test('a planned line can be logged out of turn, and another exercise added', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedSessions(context.request));
	await press(page.getByRole('button', { name: 'push', exact: true }));
	const lines = plan(page).getByRole('button', { name: /^(Logged )?\d/u });

	await press(lines.nth(2));
	await expect(lines.nth(2)).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('10');
	await press(page.getByRole('button', { name: 'Log set' }));
	await expect(lines.nth(0)).toHaveAttribute('aria-pressed', 'true');

	await press(plan(page).getByRole('button', { name: 'Pick another Exercise' }));
	await press(page.getByRole('button', { name: 'squat', exact: true }));
	await expect(page.getByRole('textbox', { name: 'Kg' })).toHaveValue('');
	await page.getByRole('textbox', { name: 'Kg' }).fill('40');
	await page.getByRole('textbox', { name: 'Reps' }).fill('6');
	await press(page.getByRole('button', { name: 'Log set' }));
	await expect(page.getByText('6 rows')).toBeVisible();
	await expect(plan(page)).toContainText('squat');
	await expect(plan(page).getByRole('button', { name: /^Logged/u })).toHaveCount(2);
});

test('a set beyond the plan takes the next number, beside last time', async ({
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
				{ name: 'Session', type: 'choice', choices: choices(['push']) },
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'choice', choices: choices(['bench']) },
				{ name: 'Set', type: 'number' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [session, date, exercise, count, reps, kg] = sets.fieldIds;
		const row = (day: string, at: number) => ({
			[session]: 'push',
			[date]: day,
			[exercise]: 'bench',
			[count]: at,
			[reps]: 8,
			[kg]: 60 + at
		});
		commit(
			insertRows(ws, sets.id, [
				row('2026-10-20', 1),
				row('2026-10-20', 2),
				row('2026-10-27', 1),
				row('2026-10-27', 2)
			]).changes
		);
		const entry = createView(ws, sets.id, {
			name: 'Log',
			type: 'entry',
			config: { match: [session, exercise] }
		});
		commit(entry.changes);
		return tablePath(sets.id, entry.id);
	});
	await page.goto(path);
	const logSet = page.getByRole('button', { name: 'Log set' });
	const lines = plan(page).getByRole('button', { name: /^(Logged )?\d/u });

	await press(logSet);
	await expect(page.getByText('5 rows')).toBeVisible();
	await press(logSet);
	await expect(page.getByText('6 rows')).toBeVisible();
	await expect(page.getByText('Set 3', { exact: true })).toBeVisible();
	await expect(lines.nth(1)).toContainText('62');

	await page.getByRole('textbox', { name: 'Reps' }).fill('6');
	await page.getByRole('textbox', { name: 'Kg' }).fill('65');
	await press(logSet);
	await expect(page.getByText('7 rows')).toBeVisible();
	await expect(lines).toHaveCount(3);
	await expect(page.getByText('Set 4', { exact: true })).toBeVisible();
});

test('a double click on Add logs one row, and the desktop button is mouse-sized', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Body');
		commit(base.changes);
		const weight = createTable(
			ws,
			base.id,
			'Weight',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(weight.changes);
		commit(insertRows(ws, weight.id, [{ [weight.fieldIds[1]]: 80 }]).changes);
		const entry = createView(ws, weight.id, { name: 'Log', type: 'entry', config: {} });
		commit(entry.changes);
		return tablePath(weight.id, entry.id);
	});
	await page.goto(path);
	const addRow = page.getByRole('button', { name: 'Add', exact: true });
	const kg = page.getByRole('textbox', { name: 'Kg' });
	await expect(page.getByText('1 row', { exact: true })).toBeVisible();

	await kg.fill('81');
	await addRow.click({ clickCount: 2 });
	await expect(page.getByText('2 rows')).toBeVisible();
	await page.waitForTimeout(600);
	await expect(page.getByText('2 rows')).toBeVisible();
	await kg.fill('81');
	await addRow.click();
	await expect(page.getByText('3 rows')).toBeVisible();

	const more = await page.getByRole('button', { name: 'More' }).boundingBox();
	const height = (await addRow.boundingBox())?.height;
	if (onPhone()) expect(height).toBeGreaterThan(more?.height ?? 0);
	else expect(height).toBe(more?.height);
});

test('the picked key scrolls into its strip, and the page stays put', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'the strip scrolls only on a phone');
	void account;
	const sessions = ['push day', 'pull day', 'legs day', 'upper day', 'lower day', 'arms day'];
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{
					name: 'Session',
					type: 'choice',
					choices: sessions.map((name) => ({ name, color: null }))
				},
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'text' },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [session, date, exercise, reps] = sets.fieldIds;
		commit(
			insertRows(ws, sets.id, [
				{ [session]: 'arms day', [date]: '2026-10-30', [exercise]: 'curl', [reps]: 8 }
			]).changes
		);
		const entry = createView(ws, sets.id, {
			name: 'Log',
			type: 'entry',
			config: { match: [session, exercise] }
		});
		commit(entry.changes);
		return tablePath(sets.id, entry.id);
	});
	await page.goto(path);
	const picked = page.getByRole('button', { name: 'arms day', pressed: true });
	await expect(picked).toBeInViewport({ ratio: 1 });
	expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('on a short screen the form comes first and the add button covers no field', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.setViewportSize({ width: onPhone() ? 390 : 520, height: 420 });
	await page.goto(await seedSessions(context.request));
	const main = page.getByRole('main');
	const add = page.getByRole('button', { name: 'Log set' });
	const kg = page.getByRole('textbox', { name: 'Kg' });
	await expect(kg).toBeVisible();
	expect(await main.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

	const [field, button, history] = await Promise.all(
		[kg, add, plan(page)].map((target) => target.boundingBox())
	);
	expect(button?.y ?? 0).toBeGreaterThanOrEqual((field?.y ?? 0) + (field?.height ?? 0));
	expect(history?.y ?? 0).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0));
	await add.scrollIntoViewIfNeeded();
	await expect(add).toBeInViewport({ ratio: 0.99 });
});

/** A meal log with a calorie goal, and restaurants rated out of ten. */
function seedFood(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Food');
		commit(base.changes);
		const meals = createTable(
			ws,
			base.id,
			'Meals',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Name', type: 'text' },
				{ name: 'kcal', type: 'number' },
				{ name: 'Address', type: 'text' },
				{ name: 'Score', type: 'rating', max: 10 },
				{ name: 'Price', type: 'currency' }
			],
			() => defaultViews(names.en)
		);
		commit(meals.changes);
		const [date, name, kcal, address, score, price] = meals.fieldIds;
		const now = new Date();
		const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
			.map((part) => String(part).padStart(2, '0'))
			.join('-');
		commit(
			insertRows(ws, meals.id, [
				{
					[date]: '2026-01-05',
					[name]: 'Porridge',
					[kcal]: 350,
					[address]: '3 High Street',
					[score]: 9,
					[price]: 12
				},
				{ [date]: today, [name]: 'Soup', [kcal]: 200 }
			]).changes
		);
		const chart = createView(ws, meals.id, {
			name: 'Per day',
			type: 'chart',
			config: { kind: 'bar', x: date, bucket: 'day', agg: 'sum', y: kcal }
		});
		commit(chart.changes);
		commit(updateRecord(ws, chart.id, { config: { ...ws.view(chart.id)?.config, goal: 2200 } }));
		const entry = createView(ws, meals.id, {
			name: 'Log',
			type: 'entry',
			config: { fields: [date, name, kcal, score, price] }
		});
		commit(entry.changes);
		return { path: tablePath(meals.id, entry.id), table: meals.id };
	});
}

const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name });

test('nothing is filled that was not typed, and a number starts from the last one', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seedFood(context.request);
	await page.goto(path);
	const name = page.getByRole('combobox', { name: 'Name' });
	const add = page.getByRole('button', { name: 'Add', exact: true });
	await expect(name).toHaveValue('');
	await expect(box(page, 'kcal')).toHaveValue('');
	await expect(box(page, 'Price')).toHaveValue('');
	await expect(add).toBeDisabled();

	await name.fill('porr');
	await press(page.getByRole('option', { name: /Porridge/u }));
	await expect(name).toHaveValue('Porridge');
	await expect(page.getByTestId('entry-filled')).toContainText('3 High Street');
	await expect(box(page, 'kcal')).toHaveValue('350');
	await expect(box(page, 'Price')).toHaveValue('');
	await expect(box(page, 'Price')).toHaveAttribute('placeholder', '12');
	await expect(page.getByRole('slider', { name: 'Score' })).not.toHaveAttribute('aria-valuenow');

	await press(page.getByRole('button', { name: 'Price plus' }));
	await expect(box(page, 'Price')).toHaveValue('13');
	await box(page, 'kcal').focus();
	await page.keyboard.type('360');
	await expect(box(page, 'kcal')).toHaveValue('360');
});

test('the day is totalled against its goal, and a ten is reachable and read back', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seedFood(context.request);
	await page.goto(path);
	const total = page.getByTestId('entry-total');
	await expect(total).toContainText('200');
	await expect(total).toContainText('2200');
	await expect(plan(page).getByRole('listitem').filter({ hasText: 'Porridge' })).toContainText(
		'9/10'
	);

	const score = page.getByRole('slider', { name: 'Score' });
	const stars = await score.boundingBox();
	expect((stars?.x ?? 0) + (stars?.width ?? 0)).toBeLessThanOrEqual(
		page.viewportSize()?.width ?? 0
	);
	const last = { x: (stars?.width ?? 0) - 4, y: (stars?.height ?? 0) / 2 };
	await (onPhone() ? score.tap({ position: last }) : score.click({ position: last }));
	await expect(score).toHaveAttribute('aria-valuenow', '10');

	await page.getByRole('combobox', { name: 'Name' }).fill('Salad');
	await box(page, 'kcal').fill('450');
	await press(page.getByRole('button', { name: 'Add', exact: true }));
	await expect(total).toContainText('650');
	await expect(plan(page).getByRole('listitem').filter({ hasText: 'Salad' })).toContainText(
		'10/10'
	);
});

test('a value that cannot be read blocks the row, and a draft outlives a reload', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seedFood(context.request);
	await page.goto(path);
	const name = page.getByRole('combobox', { name: 'Name' });
	const add = page.getByRole('button', { name: 'Add', exact: true });

	await name.fill('Stew');
	await box(page, 'kcal').fill('4oo');
	await expect(page.getByRole('alert')).toContainText('4oo');
	await expect(add).toBeDisabled();

	await page.reload();
	await expect(name).toHaveValue('Stew');
	await expect(box(page, 'kcal')).toHaveValue('4oo');
	await expect(add).toBeDisabled();

	await box(page, 'kcal').fill('400');
	await expect(page.getByRole('alert')).toHaveCount(0);
	await press(add);
	await expect(name).toHaveValue('');
	await page.reload();
	await expect(name).toHaveValue('');
});

const newRow = (page: Page): Locator => page.getByRole('group', { name: 'New row' });
const top = async (target: Locator): Promise<number> => (await target.boundingBox())?.y ?? 0;

test('the form starts with the name, and a long choice offers its most used and More', async ({
	page,
	context,
	account
}) => {
	void account;
	const labels = ['rent', 'food', 'travel', 'health', 'books', 'games', 'gifts', 'bills'];
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Money');
		commit(base.changes);
		const spent = createTable(
			ws,
			base.id,
			'Expenses',
			[
				{
					name: 'Category',
					type: 'choice',
					choices: labels.map((name) => ({ name, color: null }))
				},
				{ name: 'Label', type: 'text' },
				{ name: 'Amount', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(spent.changes);
		const [category, label, amount] = spent.fieldIds;
		commit(
			insertRows(
				ws,
				spent.id,
				['bills', 'bills', 'gifts'].map((name, at) => ({
					[category]: name,
					[label]: `item ${String(at)}`,
					[amount]: 10 + at
				}))
			).changes
		);
		const entry = createView(ws, spent.id, {
			name: 'Log',
			type: 'entry',
			config: { match: [category] }
		});
		commit(entry.changes);
		return tablePath(spent.id, entry.id);
	});
	await page.goto(path);
	const form = newRow(page);
	const chip = (name: string): Locator => form.getByRole('button', { name, exact: true });

	await expect(chip('bills')).toBeVisible();
	expect(await top(form.getByRole('combobox', { name: 'Label' }))).toBeLessThan(
		await top(chip('bills'))
	);
	await expect(chip('travel')).toHaveCount(1);
	await expect(chip('games')).toHaveCount(0);

	await press(chip('More'));
	await expect(chip('games')).toBeVisible();
	await press(chip('games'));
	await expect(chip('games')).toHaveAttribute('aria-pressed', 'true');
	await expect(chip('health')).toHaveCount(0);
});

test('a set log folds what nobody changes, and keeps the exercise after leaving', async ({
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
				{ name: 'Session', type: 'choice', choices: choices(['push']) },
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'choice', choices: choices(['bench', 'dips']) },
				{ name: 'Set', type: 'number' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number' },
				{ name: 'Grip', type: 'choice', choices: choices(['wide', 'close']) },
				{ name: 'Done', type: 'check' }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [session, date, exercise, count, reps, kg, grip, done] = sets.fieldIds;
		commit(
			insertRows(
				ws,
				sets.id,
				['2026-10-13', '2026-10-20', '2026-10-27'].flatMap((day) =>
					['bench', 'dips'].flatMap((lift) =>
						[1, 2].map((at) => ({
							[session]: 'push',
							[date]: day,
							[exercise]: lift,
							[count]: at,
							[reps]: 8,
							[kg]: 60 + at,
							[grip]: 'wide',
							[done]: true
						}))
					)
				)
			).changes
		);
		const entry = createView(ws, sets.id, {
			name: 'Log',
			type: 'entry',
			config: { match: [session, exercise] }
		});
		commit(entry.changes);
		return tablePath(sets.id, entry.id);
	});
	await page.goto(path);
	const form = newRow(page);
	const chip = (name: string): Locator => form.getByRole('button', { name, exact: true });
	const logSet = page.getByRole('button', { name: 'Log set' });

	await expect(chip('More')).toBeVisible();
	await expect(chip('wide')).toHaveCount(0);
	await expect(chip('Done')).toHaveCount(0);
	await press(chip('More'));
	await expect(chip('wide')).toBeVisible();
	await expect(chip('Done')).toBeVisible();
	await press(chip('More'));

	for (const total of [13, 14, 15, 16]) {
		await press(logSet);
		await expect(page.getByText(`${String(total)} rows`)).toBeVisible();
	}
	await page.reload();
	await expect(chip('dips')).toHaveAttribute('aria-pressed', 'true');
	await expect(form.getByText('Set 3', { exact: true })).toBeVisible();
	const button = await logSet.boundingBox();
	expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(
		page.viewportSize()?.height ?? 0
	);
});

test('a form left open past midnight counts the new day', async ({ page, context, account }) => {
	void account;
	const now = new Date();
	// The seeded day, a minute before it ends in the browser, which runs in UTC.
	const night = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
	const { path } = await seedFood(context.request);
	await page.clock.install({ time: night });
	await page.goto(path);
	const total = page.getByTestId('entry-total').locator('b');
	const soup = plan(page).getByRole('listitem').filter({ hasText: 'Soup' });
	await expect(total).toHaveText('200');
	await expect(soup).toContainText('Today');

	await page.clock.fastForward('02:00');
	await expect(total).toHaveText('0');
	await expect(soup).not.toContainText('Today');
});

test('on a phone, the row just added shows without scrolling, clear of the toast', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'a desk has the history beside the form');
	void account;
	const { path } = await seedFood(context.request);
	await page.goto(path);
	await page.getByRole('combobox', { name: 'Name' }).fill('Salad');
	await box(page, 'kcal').fill('450');
	await press(page.getByRole('button', { name: 'Add', exact: true }));

	const row = await plan(page).getByRole('listitem').filter({ hasText: 'Salad' }).boundingBox();
	const toast = await page.getByRole('status').filter({ hasText: 'Row added' }).boundingBox();
	expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(toast?.y ?? 0);
});

test('an entry view saved without its photo field adds it in one tap', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Food');
		commit(base.changes);
		const places = createTable(
			ws,
			base.id,
			'Places',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Photo', type: 'image' }
			],
			() => defaultViews(names.en)
		);
		commit(places.changes);
		const entry = createView(ws, places.id, {
			name: 'Log',
			type: 'entry',
			config: { fields: [places.fieldIds[0]] }
		});
		commit(entry.changes);
		return tablePath(places.id, entry.id);
	});
	await page.goto(path);
	const photo = newRow(page).getByRole('group', { name: 'Photo' });
	await expect(page.getByRole('combobox', { name: 'Name' })).toBeVisible();
	await expect(photo).toHaveCount(0);

	await viewSettings(page);
	const settings = page.getByRole('dialog', { name: 'View settings' });
	await press(settings.getByRole('button', { name: 'Add photo fields' }));
	await expect(settings.getByRole('button', { name: 'Add photo fields' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(photo).toBeVisible();
});

function seedDishes(request: APIRequestContext, config: (ids: string[]) => ViewConfig) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Food');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Dishes',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Address', type: 'text' },
				{ name: 'Cuisine', type: 'choice', choices: [{ name: 'thai', color: null }] }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [name, address] = table.fieldIds;
		commit(insertRows(ws, table.id, [{ [name]: 'Bao', [address]: '1 rue Neuve' }]).changes);
		const view = createView(ws, table.id, {
			name: 'Log',
			type: 'entry',
			config: config(table.fieldIds)
		});
		commit(view.changes);
		return tablePath(table.id, view.id);
	});
}

test('filling a choice field leaves "last time" on what it was read on', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(
		await seedDishes(context.request, ([name, address]) => ({ fields: [name, address] }))
	);
	await viewSettings(page);
	const dialog = page.getByRole('dialog');
	const filled = dialog.getByRole('group', { name: 'Fields to fill' });
	const matched = dialog.getByRole('group', { name: '"Last time" matches on' });
	await filled.getByRole('checkbox', { name: 'Cuisine' }).click();
	await expect(filled.getByRole('checkbox', { name: 'Cuisine' })).toBeChecked();
	await expect(matched.getByRole('checkbox', { name: 'Cuisine' })).not.toBeChecked();
});

test('the row’s name stays first when "last time" is read on it', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(
		await seedDishes(context.request, ([name, address]) => ({
			fields: [address, name],
			match: [name]
		}))
	);
	const form = page.getByRole('group', { name: 'New row' });
	await expect(form.locator('input').first()).toHaveAccessibleName('Name');
});
