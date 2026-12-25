import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	cell,
	expect,
	newView,
	passwordSignIn,
	seed,
	showRows,
	switchView,
	tableMenu,
	tablePath,
	test,
	toastButton,
	undo,
	deleteTable
} from './harness.ts';

const at = (path: string): RegExp => new RegExp(`${path}$`, 'u');

function seedSeries(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const series = createTable(ws, base.id, 'Séries', [{ name: 'Title', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(series.changes);
		commit(insertRows(ws, series.id, [{ [series.fieldIds[0]]: 'Severance' }]).changes);
		const watched = createView(ws, series.id, { name: 'Date watched', type: 'list', config: {} });
		commit(watched.changes);
		return { series: series.id, grid: series.viewIds[0], watched: watched.id };
	});
}

async function expectTableNamed(page: Page, name: string): Promise<void> {
	await expect(page).toHaveTitle(`${name} · Torsel`);
	if (test.info().project.name === 'phone') return;
	await expect(page.getByRole('banner').getByRole('link', { name })).toBeVisible();
}

test('a table and its views are addressed by their names', async ({ page, context, account }) => {
	void account;
	const { series, grid } = await seedSeries(context.request);

	await page.goto('/app/t/series');
	await expect(page.getByRole('heading', { name: 'Séries' })).toBeVisible();

	await switchView(page, 'Date watched');
	await expect(page).toHaveURL(at('/app/t/series/date-watched'));
	await switchView(page, 'Grid');
	await expect(page).toHaveURL(at('/app/t/series'));

	await page.goto(tablePath(series, grid));
	await expect(page).toHaveURL(at('/app/t/series'));
	await page.goto('/app/t/series/grid');
	await expect(page).toHaveURL(at('/app/t/series'));
	await expect(cell(page, 'Severance')).toBeVisible();
});

test('a rename moves the address, and the old one still leads there', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedSeries(context.request);
	await page.goto('/app/t/series/date-watched');

	await tableMenu(page, 'Rename table');
	await page.getByRole('textbox', { name: 'Table name' }).fill('Shows to watch');
	await page.keyboard.press('Enter');
	await expectTableNamed(page, 'Shows to watch');
	await expect(page).toHaveURL(at('/app/t/shows-to-watch/date-watched'));

	await toastButton(page, 'Undo').click();
	await expectTableNamed(page, 'Séries');
	await expect(page).toHaveURL(at('/app/t/series/date-watched'));

	await page.reload();
	await expectTableNamed(page, 'Séries');
});

test('two tables with one name each get their own address', async ({ page, context, account }) => {
	void account;
	await seed(context.request, (ws, commit) => {
		for (const [baseName, row] of [
			['Gym', 'Squat'],
			['Climbing', 'Boulder']
		]) {
			const base = createBase(ws, baseName);
			commit(base.changes);
			const sets = createTable(ws, base.id, 'Sets', [{ name: 'Name', type: 'text' }], () =>
				defaultViews(names.en)
			);
			commit(sets.changes);
			commit(insertRows(ws, sets.id, [{ [sets.fieldIds[0]]: row }]).changes);
		}
	});

	await page.goto('/app');
	const spaces = ['Gym', 'Climbing'];
	const link = page.getByRole('main').getByRole('link', { name: /^Sets/u });
	const hrefs: string[] = [];
	for (const [at, space] of spaces.entries()) {
		await page.getByRole('tab', { name: space }).click();
		await expect(link).toHaveCount(1);
		if (at > 0) await expect(link).not.toHaveAttribute('href', hrefs[0]);
		hrefs.push((await link.getAttribute('href')) ?? '');
	}
	const form = test.info().project.name === 'phone' ? '/entry' : '';
	const first = `/app/t/sets${form}`;
	expect(hrefs).toContain(first);
	expect(hrefs).toContainEqual(
		expect.stringMatching(new RegExp(`^/app/t/sets-[0-9a-z]{4}${form}$`, 'u'))
	);

	const shown = [];
	for (const href of hrefs) {
		await page.goto(href);
		await expect(page).toHaveURL(at(href));
		await showRows(page);
		shown.push(
			(
				await page
					.getByRole('gridcell', { name: /^(Squat|Boulder)$/u })
					.or(page.locator('[data-row]').getByText(/^(Squat|Boulder)$/u))
					.innerText()
			).trim()
		);
	}
	expect(shown.toSorted()).toEqual(['Boulder', 'Squat']);

	const twin = hrefs.find((href) => href !== first) ?? '';
	await page.goto('/app/t/sets');
	await deleteTable(page);
	await expect(page).toHaveURL(/\/app$/u);
	await expect(link).toHaveCount(0);
	await page.getByRole('tab', { name: spaces[hrefs.indexOf(twin)] }).click();
	await expect(link).toHaveAttribute('href', twin);
	await page.goto(twin);
	await expect(page.getByRole('heading', { name: 'Sets' })).toBeVisible();
	await expect(page).toHaveURL(at(twin));
});

test('a view made after one was deleted takes its address', async ({ page, context, account }) => {
	void account;
	await seedSeries(context.request);
	await page.goto('/app/t/series');
	await expect(page.getByRole('heading', { name: 'Séries' })).toBeVisible();

	await newView(page, 'Chart');
	await expect(page).toHaveURL(at('/app/t/series/chart'));
	await page.keyboard.press('Escape');
	await undo(page);
	await expect(page).toHaveURL(at('/app/t/series'));

	await newView(page, 'Chart');
	await expect(page).toHaveURL(at('/app/t/series/chart'));
});

test('an unknown address lands on the home with a word why', async ({ page, account }) => {
	void account;
	await page.goto('/app/t/nothing-here');
	await expect(page).toHaveURL(/\/app$/u);
	await expect(page.getByRole('status').filter({ hasText: 'Table not found' })).toBeVisible();
});

test('signed out, a table’s address comes back after signing in', async ({
	page,
	context,
	account
}) => {
	const { series } = await seedSeries(context.request);
	await context.clearCookies();
	const path = tablePath(series);

	await page.goto(path);
	await expect(page).toHaveURL(`/app/login?to=${encodeURIComponent(path)}`);
	await passwordSignIn(page, account);
	await expect(page.getByRole('heading', { name: 'Séries' })).toBeVisible();
	await expect(page).toHaveURL(at('/app/t/series'));
});

test('signed out, going on without an account from a table’s address lands home', async ({
	page,
	context
}) => {
	await context.clearCookies();
	await page.goto('/app/t/nothing-here');
	await expect(page).toHaveURL(/\/app\/login\?to=/u);
	await page.getByRole('link', { name: 'Keep using Torsel without an account' }).click();
	await expect(page).toHaveURL(/\/app$/u);
	await expect(page.getByRole('button', { name: 'New table' }).first()).toBeVisible();
});

test('a name in another script keeps its letters in the address', async ({
	page,
	context,
	account
}) => {
	void account;
	const { courses } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const made = createTable(ws, base.id, 'Курсы', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(made.changes);
		return { courses: made.id };
	});

	await page.goto(tablePath(courses));
	await expect(page.getByRole('heading', { name: 'Курсы' })).toBeVisible();
	await expect(page).toHaveURL(at(`/app/t/${encodeURIComponent('курсы')}`));
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Курсы' })).toBeVisible();
	await expect(page).toHaveURL(at(`/app/t/${encodeURIComponent('курсы')}`));
});
