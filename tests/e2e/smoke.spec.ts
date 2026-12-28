import {
	askCode,
	codeBox,
	expect,
	newAccount,
	RETRY_RESET,
	test,
	newRowButton,
	nameTable,
	newRowFields,
	showRows,
	editCell
} from './harness.ts';

test('signs in from the sheet, over the screen it was asked on', async ({ page }) => {
	const account = newAccount();

	await page.goto('/app/settings');
	await page.getByRole('link', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Sign in or create an account' })).toBeVisible();
	await expect(page.locator('input[type="password"]')).toHaveCount(0);

	const code = await askCode(page, account.email);
	await codeBox(page).fill(code === '000000' ? '111111' : '000000');
	await expect(page.getByRole('alert')).toHaveText('That code is wrong or has expired.');

	await codeBox(page).fill(code);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL(/\/app\/settings$/u);
	await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('creates a table, adds a row and edits its cell', async ({ page, context, account }) => {
	void account;
	await page.goto('/app');

	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);

	await newRowButton(page).click();
	await newRowFields(page).getByLabel('Name', { exact: true }).fill('Squat');
	await page.getByRole('button', { name: 'Add', exact: true }).last().click();
	await showRows(page);
	await editCell(page, 'Squat', 'Bench');

	await expect
		.poll(async () => {
			const response = await context.request.post('/api/sync', {
				...RETRY_RESET,
				data: { watermark: 0, push: [] }
			});
			return JSON.stringify(await response.json());
		})
		.toContain('Bench');
});
