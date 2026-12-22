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
