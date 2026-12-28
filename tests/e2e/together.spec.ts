import type { Page } from '@playwright/test';

import { createBase, createTable, defaultViews, insertRows } from '../../src/lib/core/actions.ts';
import names from '../../src/lib/i18n/names.ts';
import {
	cell,
	columnMenu,
	expect,
	seed,
	signIn,
	tablePath,
	test,
	watchErrors,
	gridOnly
} from './harness.ts';

async function openStyles(page: Page): Promise<void> {
	await page.getByRole('row').nth(1).getByRole('gridcell').nth(1).click();
	await expect(page.getByRole('listbox', { name: 'Style' })).toBeVisible();
}

async function addStyle(page: Page, name: string): Promise<void> {
	await openStyles(page);
	await page.getByRole('combobox', { name: 'Style' }).fill(name);
	await page.getByRole('option', { name: `Add "${name}"` }).click();
	await expect(cell(page, name)).toBeVisible();
}

test('two devices offline each add a choice and change a setting, and both keep all four', async ({
	page,
	context,
	browser,
	account,
	pageErrors
}) => {
	gridOnly();
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Style', type: 'choice', choices: [{ name: 'Strict', color: null }] },
				{ name: 'Note', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: 'Squat' }]).changes);
		return tablePath(table.id);
	});
	const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(other, account);
	const second = await other.newPage();
	watchErrors(second, pageErrors);
	const devices = [
		{ at: page, on: context },
		{ at: second, on: other }
	];
	for (const { at, on } of devices) {
		await at.goto(path);
		await expect(cell(at, 'Squat')).toBeVisible();
		await on.setOffline(true);
	}

	await addStyle(page, 'Tempo');
	await columnMenu(page, 'Note', 'Hide');
	await addStyle(second, 'Paused');
	await columnMenu(second, 'Exercise', 'Group rows');

	for (const { at, on } of devices) {
		const sent = at.waitForResponse('**/api/sync');
		await on.setOffline(false);
		await sent;
	}
	const pulled = page.waitForResponse('**/api/sync');
	await page.reload();
	await pulled;

	for (const { at } of devices) {
		await expect(at.getByRole('columnheader', { name: 'Style' })).toBeVisible();
		await expect(at.getByRole('columnheader', { name: 'Note' })).toHaveCount(0);
		await expect(at.getByRole('grid').locator('tr[data-group]')).toHaveCount(1);
	}
	await page.getByRole('gridcell', { name: /^(Tempo|Paused)$/u }).click();
	const styles = page.getByRole('listbox', { name: 'Style' }).getByRole('option');
	await expect(styles.filter({ hasText: 'Strict' })).toHaveCount(1);
	await expect(styles.filter({ hasText: 'Tempo' })).toHaveCount(1);
	await expect(styles.filter({ hasText: 'Paused' })).toHaveCount(1);
	await other.close();
});
