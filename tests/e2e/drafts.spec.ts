import type { APIRequestContext, Page } from '@playwright/test';

import names from '../../src/lib/i18n/names.ts';
import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	cell,
	expect,
	gridOnly,
	openRowButtons,
	RETRY_RESET,
	newRowButton,
	seed,
	seedLifts,
	tablePath,
	test,
	watchErrors,
	writtenElsewhere
} from './harness.ts';

type Leave = (page: Page) => Promise<Page>;

const LEAVES: Record<string, Leave> = {
	reload: async (page) => {
		await page.reload();
		return page;
	},
	'a closed tab': async (page) => {
		const context = page.context();
		await page.close({ runBeforeUnload: true });
		return context.newPage();
	},
	/** The renderer dies with no event at all, as when the system kills the app. */
	'a killed app': async (page) => {
		const context = page.context();
		const session = await context.newCDPSession(page);
		const crashed = page.waitForEvent('crash');
		void session.send('Page.crash').catch(() => undefined);
		await crashed;
		await page.close();
		return context.newPage();
	}
};

async function serverRecords(request: APIRequestContext): Promise<string> {
	const response = await request.post('/api/sync', {
		...RETRY_RESET,
		data: { watermark: 0, push: [] }
	});
	return JSON.stringify(await response.json());
}

const grid = (page: Page) => page.getByRole('gridcell').getByRole('textbox');
const dialog = (page: Page) => page.getByRole('dialog');
// The header's "New row" goes to the grid's blank row: the dialog opens from that row.
const addRow = (page: Page) => newRowButton(page);
const openRow = (page: Page) => openRowButtons(page).click();

let path: string;

// With no form, a phone's new rows open in a sheet as a desk's do.
const withForm = (): boolean => test.info().project.name !== 'phone';

test.beforeEach(async ({ page, context, account }) => {
	void account;
	path = await seedLifts(context.request, { form: withForm() });
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
});

async function left(page: Page, leave: Leave, errors: string[], to: string = path): Promise<Page> {
	const next = await leave(page);
	if (next !== page) watchErrors(next, errors);
	await next.goto(to);
	return next;
}

for (const [name, leave] of Object.entries(LEAVES)) {
	test(`a cell typed and not validated survives ${name}`, async ({ page, context, pageErrors }) => {
		gridOnly();
		await cell(page, 'Squat').dblclick();
		await grid(page).fill('Bench');

		const next = await left(page, leave, pageErrors);
		if (name === 'a killed app') {
			await expect(grid(next)).toHaveValue('Bench');
			await grid(next).press('Enter');
		}
		await expect(cell(next, 'Bench')).toBeVisible();
		await expect.poll(() => serverRecords(context.request)).toContain('Bench');
		await next.reload();
		await expect(cell(next, 'Bench')).toBeVisible();
		await expect(grid(next)).toHaveCount(0);
	});

	test(`a number that does not read is not written, and comes back after ${name}`, async ({
		page,
		context,
		pageErrors
	}) => {
		gridOnly();
		await cell(page, '100').dblclick();
		await grid(page).fill('12abc');

		const next = await left(page, leave, pageErrors);
		await expect(grid(next)).toHaveValue('12abc');
		await grid(next).press('Escape');
		await expect(cell(next, '100')).toBeVisible();
		expect(await serverRecords(context.request)).not.toContain('12abc');
		await next.reload();
		await expect(cell(next, '100')).toBeVisible();
		await expect(grid(next)).toHaveCount(0);
	});

	test(`a new row typed in its dialog survives ${name}`, async ({ page, pageErrors }) => {
		await addRow(page).click();
		await dialog(page).getByLabel('Exercise', { exact: true }).fill('Deadlift');
		await dialog(page).getByLabel('Kg', { exact: true }).fill('14x');

		const next = await left(page, leave, pageErrors);
		await expect(dialog(next).getByLabel('Exercise', { exact: true })).toHaveValue('Deadlift');
		await expect(dialog(next).getByLabel('Kg', { exact: true })).toHaveValue('14x');
		await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(next.getByText('"14x" isn\'t a number.')).toBeVisible();
		await dialog(next).getByLabel('Kg', { exact: true }).fill('140');
		await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(cell(next, 'Deadlift')).toBeVisible();
		await next.reload();
		await expect(cell(next, '140')).toBeVisible();
		await expect(dialog(next)).toHaveCount(0);
	});

	test(`a row edited in its dialog survives ${name}`, async ({ page, context, pageErrors }) => {
		await openRow(page);
		await dialog(page).getByLabel('Exercise', { exact: true }).fill('Bench');

		const next = await left(page, leave, pageErrors);
		if (name === 'a killed app') {
			await expect(dialog(next).getByLabel('Exercise', { exact: true })).toHaveValue('Bench');
			await next.keyboard.press('Escape');
		}
		await expect(cell(next, 'Bench')).toBeVisible();
		await expect.poll(() => serverRecords(context.request)).toContain('Bench');
	});
}

/** Reloads with the first sync held; `answer` lets it through, with a value changed elsewhere, and waits for it. */
async function reloadBeforeSync(
	page: Page,
	request: APIRequestContext
): Promise<() => Promise<void>> {
	const freed = Promise.withResolvers<void>();
	await page.route('**/api/sync', async (route) => {
		await freed.promise;
		await route.continue();
	});
	await page.reload();
	await expect(cell(page, 'Squat')).toBeVisible();
	return async () => {
		await writtenElsewhere(request, 100, 82);
		freed.resolve();
		await expect(
			page
				.getByRole('gridcell', { name: '82', exact: true, includeHidden: true })
				.or(page.locator('[data-row]').getByText('82', { exact: true }))
		).toHaveCount(1);
	};
}

const sheets = (page: Page) => page.getByRole('dialog', { includeHidden: true });

test('a new row typed before the first sync answer keeps its one dialog, and is added once', async ({
	page,
	context
}) => {
	gridOnly();
	const answer = await reloadBeforeSync(page, context.request);
	await addRow(page).click();
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Deadlift');
	await answer();
	await expect(sheets(page)).toHaveCount(1);
	await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
	await expect(cell(page, 'Deadlift')).toHaveCount(1);
	await expect(sheets(page)).toHaveCount(0);
});

test('a row edited before the first sync answer keeps its one dialog', async ({
	page,
	context
}) => {
	const answer = await reloadBeforeSync(page, context.request);
	await openRow(page);
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Bench');
	await answer();
	await expect(sheets(page)).toHaveCount(1);
	await expect(dialog(page).getByLabel('Exercise', { exact: true })).toHaveValue('Bench');
	await page.keyboard.press('Escape');
	await expect(cell(page, 'Bench')).toBeVisible();
	await expect(sheets(page)).toHaveCount(0);
});

test('a new row and an edited one left typed come back one after the other', async ({
	page,
	pageErrors
}) => {
	gridOnly();
	await openRow(page);
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Bench');
	const kept = await page.evaluate(() => ({ ...localStorage }));
	await page.keyboard.press('Escape');
	await addRow(page).click();
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Deadlift');
	const gone = await LEAVES['a killed app'](page);
	watchErrors(gone, pageErrors);
	await gone.addInitScript((drafts) => {
		if (sessionStorage.getItem('put back') !== null) return;
		sessionStorage.setItem('put back', 'yes');
		for (const [key, text] of Object.entries(drafts)) {
			if (key.startsWith('torsel.draft.row.')) localStorage.setItem(key, text);
		}
	}, kept);
	await gone.goto(path);

	await expect(dialog(gone)).toBeVisible();
	await gone.waitForTimeout(500);
	await expect(sheets(gone)).toHaveCount(1);
	for (const done of [1, 2]) {
		if (await dialog(gone).getByRole('button', { name: 'Add', exact: true }).isVisible()) {
			await expect(dialog(gone).getByLabel('Exercise', { exact: true })).toHaveValue('Deadlift');
			await dialog(gone).getByRole('button', { name: 'Add', exact: true }).click();
			await expect(
				gone
					.getByRole('gridcell', { name: 'Deadlift', includeHidden: true })
					.or(gone.locator('[data-row]').getByText('Deadlift', { exact: true }))
			).toHaveCount(1);
		} else {
			await expect(dialog(gone).getByLabel('Exercise', { exact: true })).toHaveValue('Bench');
			await gone.keyboard.press('Escape');
		}
		await expect(sheets(gone)).toHaveCount(done === 1 ? 1 : 0);
	}
	await expect(cell(gone, 'Bench')).toBeVisible();
	await expect(cell(gone, 'Deadlift')).toBeVisible();
});

/** A second table, reached without leaving the page. */
function seedRuns(request: APIRequestContext): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Road');
		commit(base.changes);
		const runs = createTable(ws, base.id, 'Runs', [{ name: 'Route', type: 'text' }], () =>
			defaultViews(names.en).filter((view) => withForm() || view.type !== 'entry')
		);
		commit(runs.changes);
		commit(insertRows(ws, runs.id, [{ [runs.fieldIds[0]]: 'Canal' }]).changes);
		return tablePath(runs.id);
	});
}

async function jumpTo(page: Page, name: string): Promise<void> {
	await page.keyboard.press('Control+p');
	await page.getByRole('combobox', { name: 'Search' }).fill(name);
	await page
		.getByRole('listbox', { name: 'Search' })
		.getByRole('option', { name: new RegExp(`^\\s*${name}`, 'u') })
		.click();
	await expect(page.getByRole('heading', { name, includeHidden: true })).toHaveCount(1);
}

test('a row sheet brought back keeps what it holds when its table is left', async ({
	page,
	context,
	pageErrors
}) => {
	await seedRuns(context.request);
	await page.reload();
	await openRow(page);
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Bench');
	const next = await left(page, LEAVES['a killed app'], pageErrors);
	await expect(dialog(next).getByLabel('Exercise', { exact: true })).toHaveValue('Bench');

	await jumpTo(next, 'Runs');
	await expect(sheets(next)).toHaveCount(0);
	await jumpTo(next, 'Lifts');
	await expect(cell(next, 'Bench')).toBeVisible();
	await expect(sheets(next)).toHaveCount(0);
});

test('a new row brought back stays with its table', async ({ page, context, pageErrors }) => {
	const runs = await seedRuns(context.request);
	await page.goto(runs);
	await addRow(page).click();
	await dialog(page).getByLabel('Route', { exact: true }).fill('Hill');
	await page.goto(path);
	await addRow(page).click();
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Deadlift');
	const next = await left(page, LEAVES['a killed app'], pageErrors);
	await expect(dialog(next).getByLabel('Exercise', { exact: true })).toHaveValue('Deadlift');
	await jumpTo(next, 'Runs');
	await expect(dialog(next).getByLabel('Exercise', { exact: true })).toHaveValue('Deadlift');
	await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog(next).getByLabel('Route', { exact: true })).toHaveValue('Hill');
	await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
	await expect(cell(next, 'Hill')).toBeVisible();
	await jumpTo(next, 'Lifts');
	await expect(cell(next, 'Deadlift')).toBeVisible();
});

test('text a number field cannot read never erases the number in the row dialog', async ({
	page
}) => {
	await openRow(page);
	await dialog(page).getByLabel('Kg', { exact: true }).fill('12abc');
	await dialog(page).getByLabel('Exercise', { exact: true }).focus();
	await expect(page.getByText('"12abc" isn\'t a number.')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(cell(page, '100')).toBeVisible();
});

const offer = (page: Page) => page.getByTestId('typed-offer');
const replace = (page: Page) => offer(page).getByRole('button', { name: 'Replace' });

test('a cell changed elsewhere keeps the newer value and offers the typed one', async ({
	page,
	context,
	pageErrors
}) => {
	gridOnly();
	await cell(page, '100').dblclick();
	await grid(page).fill('95');
	const gone = await LEAVES['a killed app'](page);
	watchErrors(gone, pageErrors);
	await writtenElsewhere(context.request, 100, 82);
	await gone.goto(path);

	await expect(cell(gone, '82')).toBeVisible();
	await expect(offer(gone)).toContainText('You typed "95"');
	await expect(grid(gone)).toHaveCount(0);
	expect(await serverRecords(context.request)).not.toContain(':95');
	await gone.reload();
	await expect(cell(gone, '82')).toBeVisible();
	await replace(gone).click();
	await expect(cell(gone, '95')).toBeVisible();
	await expect(offer(gone)).toHaveCount(0);
	await expect.poll(() => serverRecords(context.request)).toContain(':95');
});

test('a row dialog field changed elsewhere keeps the newer value and offers the typed one', async ({
	page,
	context,
	pageErrors
}) => {
	await openRow(page);
	await dialog(page).getByLabel('Exercise', { exact: true }).fill('Bench');
	await dialog(page).getByLabel('Kg', { exact: true }).fill('95');
	const gone = await LEAVES['a killed app'](page);
	watchErrors(gone, pageErrors);
	await writtenElsewhere(context.request, 100, 82);
	await gone.goto(path);

	await expect(dialog(gone).getByLabel('Kg', { exact: true })).toHaveValue('82');
	await expect(dialog(gone).getByLabel('Exercise', { exact: true })).toHaveValue('Bench');
	// The grid cell behind offers the same value, in a dialog of its own.
	const offered = gone.getByRole('dialog', { name: 'Bench' }).getByTestId('typed-offer');
	await expect(offered).toHaveCount(1);
	await expect(offered).toContainText('You typed "95"');
	await offered.getByRole('button', { name: 'Replace' }).click();
	await expect(dialog(gone).getByLabel('Kg', { exact: true })).toHaveValue('95');
	await expect(offer(gone)).toHaveCount(0);
	await expect.poll(() => serverRecords(context.request)).toContain(':95');
});

test('a planned number changed elsewhere shows in the entry form beside the typed one', async ({
	page,
	context,
	pageErrors
}) => {
	const log = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Log');
		commit(base.changes);
		const choices = (names: string[]) => names.map((name) => ({ name, color: null }));
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Session', type: 'choice', choices: choices(['push']) },
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'choice', choices: choices(['bench']) },
				{ name: 'Reps', type: 'number' },
				{ name: 'Load', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [session, date, exercise, reps, load] = sets.fieldIds;
		commit(
			insertRows(ws, sets.id, [
				{
					[session]: 'push',
					[date]: '2026-10-30',
					[exercise]: 'bench',
					[reps]: 8,
					[load]: 60
				}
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
	await page.goto(log);
	const load = page.getByRole('textbox', { name: 'Load' });
	await expect(load).toHaveValue('60');
	await load.fill('67.5');
	const gone = await LEAVES['a killed app'](page);
	watchErrors(gone, pageErrors);
	await writtenElsewhere(context.request, 60, 62.5);
	await gone.goto(log);

	const again = gone.getByRole('textbox', { name: 'Load' });
	await expect(again).toHaveValue('62.5');
	await expect(offer(gone)).toContainText('You typed "67.5"');
	await replace(gone).click();
	await expect(again).toHaveValue('67.5');
	await expect(offer(gone)).toHaveCount(0);
});

test.describe('in fr-FR', () => {
	test.use({ locale: 'fr-FR' });

	test('the offer is said in French and can be dismissed', async ({
		page,
		context,
		pageErrors
	}) => {
		gridOnly();
		await cell(page, '100').dblclick();
		await grid(page).fill('95');
		const gone = await LEAVES['a killed app'](page);
		watchErrors(gone, pageErrors);
		await writtenElsewhere(context.request, 100, 82);
		await gone.goto(path);

		await expect(offer(gone)).toContainText('Tu avais tapé «\u00a095\u00a0»');
		await expect(offer(gone).getByRole('button', { name: 'Remplacer' })).toBeVisible();
		await offer(gone).getByRole('button', { name: 'Ignorer' }).click();
		await expect(offer(gone)).toHaveCount(0);
		await gone.reload();
		await expect(cell(gone, '82')).toBeVisible();
		await expect(offer(gone)).toHaveCount(0);
	});
});
