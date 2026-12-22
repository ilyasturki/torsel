import type { APIRequestContext } from '@playwright/test';

import type { Rec } from '../../src/lib/core/model.ts';
import { cell, editCell, expect, RETRY_RESET, seedLifts, test } from './harness.ts';

async function serverHolds(request: APIRequestContext, value: string): Promise<boolean> {
	const response = await request.post('/api/sync', {
		...RETRY_RESET,
		data: { watermark: 0, push: [] }
	});
	const { records } = (await response.json()) as { records: Rec[] };
	return records.some((rec) => Object.values(rec.data).includes(value));
}

test('a change reaches the server though the tab closes before the next sync', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await editCell(page, 'Squat', 'Bench');
	await page.close({ runBeforeUnload: true });

	await expect.poll(() => serverHolds(context.request, 'Bench')).toBe(true);
});

test('the browser is asked to keep this device’s data once signed in', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.addInitScript(() => {
		navigator.storage.persist = () => {
			document.documentElement.dataset.persist = 'asked';
			return Promise.resolve(true);
		};
	});
	await page.goto(await seedLifts(context.request));
	await expect(page.locator('html')).toHaveAttribute('data-persist', 'asked');
});

test('leaving while a save failed warns', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedLifts(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();
	await page.evaluate(() => {
		IDBObjectStore.prototype.put = () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
	});
	await editCell(page, 'Squat', 'Bench');
	await expect(page.getByText('Couldn’t save on this device')).toBeVisible();

	const warned = page.waitForEvent('dialog');
	await page.close({ runBeforeUnload: true });
	const dialog = await warned;
	expect(dialog.type()).toBe('beforeunload');
	await dialog.dismiss();
});
