import type { APIRequestContext, Page } from '@playwright/test';

import { cell, expect, RETRY_RESET, seedLifts, test, watchErrors } from './harness.ts';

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
const addRow = (page: Page) => page.getByRole('button', { name: 'New row', exact: true }).first();
const openRow = (page: Page) => page.getByRole('button', { name: 'Open row' }).click();

let path: string;

test.beforeEach(async ({ page, context, account }) => {
	void account;
	path = await seedLifts(context.request);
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
		await dialog(page).getByLabel('Exercise').fill('Deadlift');
		await dialog(page).getByLabel('Kg').fill('14x');

		const next = await left(page, leave, pageErrors);
		await expect(dialog(next).getByLabel('Exercise')).toHaveValue('Deadlift');
		await expect(dialog(next).getByLabel('Kg')).toHaveValue('14x');
		await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(next.getByText('"14x" isn\'t a number.')).toBeVisible();
		await dialog(next).getByLabel('Kg').fill('140');
		await dialog(next).getByRole('button', { name: 'Add', exact: true }).click();
		await expect(cell(next, 'Deadlift')).toBeVisible();
		await next.reload();
		await expect(cell(next, '140')).toBeVisible();
		await expect(dialog(next)).toHaveCount(0);
	});

	test(`a row edited in its dialog survives ${name}`, async ({ page, context, pageErrors }) => {
		await openRow(page);
		await dialog(page).getByLabel('Exercise').fill('Bench');

		const next = await left(page, leave, pageErrors);
		if (name === 'a killed app') {
			await expect(dialog(next).getByLabel('Exercise')).toHaveValue('Bench');
			await next.keyboard.press('Escape');
		}
		await expect(cell(next, 'Bench')).toBeVisible();
		await expect.poll(() => serverRecords(context.request)).toContain('Bench');
	});
}

test('text a number field cannot read never erases the number in the row dialog', async ({
	page
}) => {
	await openRow(page);
	await dialog(page).getByLabel('Kg').fill('12abc');
	await dialog(page).getByLabel('Exercise').focus();
	await expect(page.getByText('"12abc" isn\'t a number.')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(cell(page, '100')).toBeVisible();
});
