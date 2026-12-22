import type { BrowserContext, Page } from '@playwright/test';

import { cell, editCell, expect, seedLifts, signIn, test, watchErrors } from './harness.ts';

const HOUR = 3_600_000;
const YEAR = 365 * 24 * HOUR;

/** Back online, which the page hears of at once. */
async function reconnect(context: BrowserContext, page: Page): Promise<void> {
	const answered = page.waitForResponse(
		async (response) =>
			response.url().endsWith('/api/sync') && !('skewed' in ((await response.json()) as object))
	);
	await context.setOffline(false);
	await answered;
}

for (const [name, wrong] of [
	['an hour slow', -HOUR],
	['a year fast', YEAR]
] as const) {
	for (const [when, before] of [
		['from the start', true],
		['once offline', false]
	] as const) {
		test(`a device ${name} ${when} keeps its edit, and yields to a later one`, async ({
			page,
			context,
			browser,
			account,
			pageErrors
		}) => {
			const path = await seedLifts(context.request);
			await page.goto(path);
			await expect(cell(page, 'Squat')).toBeVisible();

			const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
			await signIn(other, account);
			const off = await other.newPage();
			watchErrors(off, pageErrors);
			await off.clock.install({ time: Date.now() + (before ? wrong : 0) });
			await off.goto(path);
			await expect(cell(off, 'Squat')).toBeVisible();
			await other.setOffline(true);
			if (!before) await off.clock.setSystemTime(Date.now() + wrong);

			const sent = page.waitForResponse('**/api/sync');
			await editCell(page, 'Squat', 'First');
			await sent;
			await editCell(off, 'Squat', 'Second');
			await reconnect(other, off);
			await page.reload();
			await expect(cell(page, 'Second')).toBeVisible();

			const later = page.waitForResponse('**/api/sync');
			await editCell(page, 'Second', 'Third');
			await later;
			await off.reload();
			await expect(cell(off, 'Third')).toBeVisible();
			await other.close();
		});
	}
}

test('a second tab leaves the edit of a fast device dated when it was made', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	const path = await seedLifts(context.request);
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();

	const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(other, account);
	const off = await other.newPage();
	watchErrors(off, pageErrors);
	await off.clock.install({ time: Date.now() });
	await off.goto(path);
	await expect(cell(off, 'Squat')).toBeVisible();
	const second = await other.newPage();
	watchErrors(second, pageErrors);
	await second.goto(path);
	await expect(cell(second, 'Squat')).toBeVisible();
	await other.setOffline(true);
	await off.clock.setSystemTime(Date.now() + YEAR);

	await editCell(off, 'Squat', 'First');
	await expect(cell(second, 'First')).toBeVisible();
	const sent = page.waitForResponse('**/api/sync');
	await editCell(page, 'Squat', 'Later');
	await sent;

	// The second tab only follows the first one, which has time to hear from it before the server.
	await second.route('**/api/sync', () => undefined);
	await off.route('**/api/sync', async (route) => {
		const response = await route.fetch();
		await new Promise((resolve) => setTimeout(resolve, 500));
		await route.fulfill({ response });
	});
	await reconnect(other, off);
	await off.waitForTimeout(4000);

	await page.reload();
	await expect(cell(page, 'Later')).toBeVisible();
	await expect(cell(off, 'Later')).toBeVisible();
	await expect(cell(second, 'Later')).toBeVisible();
	await other.close();
});

test('a server that sends no time, as an older one does, leaves the edits readable', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();
	await context.route('**/api/sync', async (route) => {
		const response = await route.fetch();
		const { records, watermark, refused } = (await response.json()) as Record<string, unknown>;
		await route.fulfill({ response, json: { records, watermark, refused } });
	});

	for (const [from, to] of [
		['Squat', 'First'],
		['First', 'Second']
	]) {
		const sent = page.waitForResponse('**/api/sync');
		await editCell(page, from, to);
		await sent;
	}
	await context.unroute('**/api/sync');
	await page.reload();
	await expect(cell(page, 'Second')).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: /sync/iu })).toBeHidden();
});
