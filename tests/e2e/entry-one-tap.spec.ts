import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import { expect, seed, tablePath, test } from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());
const choices = (list: string[]) => list.map((name) => ({ name, color: null }));

const LIFTS = ['Bench', 'Squat', ...Array.from({ length: 12 }, (_, at) => `Lift ${at}`)];

/** A log of sets matched on the lift alone, with one day of history. */
function seedLog(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const log = createTable(
			ws,
			base.id,
			'Log',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Lift', type: 'choice', choices: choices(LIFTS) },
				{ name: 'Set', type: 'number' },
				{ name: 'Kg', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(log.changes);
		const [date, lift, count, kg, reps] = log.fieldIds;
		const row = (name: string, at: number, load: number, times: number) => ({
			[date]: '2026-01-05',
			[lift]: name,
			[count]: at,
			[kg]: load,
			[reps]: times
		});
		commit(
			insertRows(ws, log.id, [
				row('Bench', 1, 60, 8),
				row('Bench', 2, 60, 7),
				row('Squat', 1, 100, 5),
				row('Squat', 2, 100, 5)
			]).changes
		);
		const entry = createView(ws, log.id, {
			name: 'Log in',
			type: 'entry',
			config: { match: [lift] }
		});
		commit(entry.changes);
		return tablePath(log.id, entry.id);
	});
}

const form = (page: Page): Locator => page.getByRole('group', { name: 'New row' });
const chip = (page: Page, name: string): Locator =>
	form(page).getByRole('button', { name, exact: true });
const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name });
const add = (page: Page): Locator => page.getByRole('button', { name: 'Add', exact: true });

test.beforeEach(async ({ account }) => {
	void account;
});

test('the last numbers stay filled, so the next identical row is one tap', async ({
	page,
	context
}) => {
	await page.goto(await seedLog(context.request));
	await press(chip(page, 'Bench'));
	await expect(box(page, 'Kg')).toHaveValue('60');
	await expect(box(page, 'Reps')).toHaveValue('7');
	await press(add(page));
	await expect(page.getByText('5 rows')).toBeVisible();
	await expect(box(page, 'Kg')).toHaveValue('60');
	await expect(box(page, 'Reps')).toHaveValue('7');
	await expect(add(page)).toBeEnabled();
});

test('the history shows the reps beside the weight', async ({ page, context }) => {
	await page.goto(await seedLog(context.request));
	const history = page.getByRole('group', { name: 'Last time' });
	await expect(history.getByText('Kg', { exact: true })).toBeVisible();
	await expect(history.getByText('Reps', { exact: true })).toBeVisible();
});

test('another lift brings its own numbers, and none is offered before one is picked', async ({
	page,
	context
}) => {
	await page.goto(await seedLog(context.request));
	await expect(chip(page, 'Bench')).toBeVisible();
	await expect(box(page, 'Kg')).toHaveValue('');
	await expect(box(page, 'Reps')).toHaveValue('');
	await expect(form(page).getByRole('button', { name: /Jan 5/u })).toHaveCount(0);

	await press(chip(page, 'Bench'));
	await box(page, 'Kg').fill('62');
	await press(chip(page, 'Squat'));
	await expect(box(page, 'Kg')).toHaveValue('100');
	await expect(box(page, 'Reps')).toHaveValue('5');
});

test('the keyboard goes from the weight to the reps', async ({ page, context }) => {
	await page.goto(await seedLog(context.request));
	await press(chip(page, 'Bench'));
	await expect(box(page, 'Kg')).toHaveAttribute('enterkeyhint', 'next');
	await box(page, 'Kg').fill('65');
	await box(page, 'Kg').press('Enter');
	await expect(box(page, 'Reps')).toBeFocused();
	await expect(page.getByText('4 rows')).toBeVisible();
});

test('a lift searched and not found is added with the name typed', async ({ page, context }) => {
	await page.goto(await seedLog(context.request));
	await press(chip(page, 'More'));
	await box(page, 'Search Lift').fill('Face Pull');
	await press(form(page).getByRole('button', { name: 'Face Pull' }));
	await expect(chip(page, 'Face Pull')).toHaveAttribute('aria-pressed', 'true');
	await box(page, 'Kg').fill('20');
	await box(page, 'Reps').fill('12');
	await press(add(page));
	await expect(page.getByText('5 rows')).toBeVisible();
});

test('a second tap on the lift being logged keeps it', async ({ page, context }) => {
	await page.goto(await seedLog(context.request));
	await press(chip(page, 'Bench'));
	await press(chip(page, 'Bench'));
	await expect(chip(page, 'Bench')).toHaveAttribute('aria-pressed', 'true');
	await expect(add(page)).toBeEnabled();
});

for (const [name, days] of [
	['with days of sets behind it', ['2026-01-05', '2026-01-07', '2026-01-09']],
	['still new', []]
] as const) {
	test(`a log with no set number, ${name}, keeps the lift from set to set`, async ({
		page,
		context
	}) => {
		const log = await seed(context.request, (ws, commit) => {
			const base = createBase(ws, 'Gym');
			commit(base.changes);
			const made = createTable(
				ws,
				base.id,
				'Log',
				[
					{ name: 'Date', type: 'date' },
					{ name: 'Lift', type: 'choice', choices: choices(['Bench', 'Squat']) },
					{ name: 'Kg', type: 'number' },
					{ name: 'Reps', type: 'number' }
				],
				() => defaultViews(names.en)
			);
			commit(made.changes);
			const [date, lift, kg, reps] = made.fieldIds;
			commit(
				insertRows(
					ws,
					made.id,
					days.flatMap((day) =>
						[5, 3, 1].map((times) => ({ [date]: day, [lift]: 'Bench', [kg]: 60, [reps]: times }))
					)
				).changes
			);
			const entry = ws.views(made.id).find((view) => view.type === 'entry')!;
			return { path: tablePath(made.id, entry.id), rows: tablePath(made.id) };
		});

		await page.goto(log.path);
		await press(chip(page, 'Squat'));
		for (const kg of ['101', '102', '103']) {
			await box(page, 'Kg').fill(kg);
			await box(page, 'Reps').fill('4');
			await press(add(page));
			await expect(chip(page, 'Squat')).toHaveAttribute('aria-pressed', 'true');
		}
		await page.goto(log.rows);
		const rows = (onPhone() ? page.locator('[data-row]') : page.getByRole('row')).filter({
			hasText: /10[123]/u
		});
		await expect(rows).toHaveText([/Squat/u, /Squat/u, /Squat/u]);
	});
}
