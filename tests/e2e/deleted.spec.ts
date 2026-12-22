import type { Locator, Page } from '@playwright/test';

import { createBase, createTable, defaultViews } from '../../src/lib/core/actions.ts';
import names from '../../src/lib/i18n/names.ts';
import {
	askPanel,
	cell,
	expect,
	expectListed,
	homeMenu,
	mint,
	openAsk,
	rpc,
	seed,
	seedLifts,
	tableMenu,
	test,
	toastButton
} from './harness.ts';

const deleted = (page: Page, title = 'Recently deleted'): Locator =>
	page.locator('section').filter({ has: page.getByRole('heading', { name: title }) });

test('a deleted table comes back from Settings with its rows, and Undo takes it away again', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seedLifts(context.request);
	await page.goto('/app/settings');
	await expect(page.getByText('All data on this device')).toBeVisible();
	await expect(deleted(page)).toHaveCount(0);

	await page.goto(path);
	await tableMenu(page, 'Delete table');
	await expect(page).toHaveURL(/\/app$/u);
	await page.goto('/app/settings');
	await expect(deleted(page)).toContainText(/Lifts\s*Table, 1 row, deleted /u);

	await deleted(page).getByRole('button', { name: 'Restore Lifts' }).click();
	await expect(deleted(page)).toHaveCount(0);
	await toastButton(page, 'Undo').click();
	await expect(deleted(page)).toContainText('Lifts');
	await deleted(page).getByRole('button', { name: 'Restore Lifts' }).click();
	await expect(deleted(page)).toHaveCount(0);

	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
});

test('the list shows its last five, then all, and focus moves on to the next', async ({
	page,
	context,
	account
}) => {
	void account;
	const long = 'A'.repeat(120);
	const ids = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		return [...Array.from({ length: 6 }, (_, at) => `Table ${at}`), long].map((name) => {
			const table = createTable(ws, base.id, name, [{ name: 'Name', type: 'text' }], () =>
				defaultViews(names.en)
			);
			commit(table.changes);
			return { base: base.id, id: table.id };
		});
	});
	const token = await mint(context.request);
	for (const { base, id } of ids) await rpc(context.request, token, 'delete', { base, id });

	await page.goto('/app/settings');
	const restore = deleted(page).getByRole('button', { name: /^Restore/u });
	await expect(restore).toHaveCount(5);
	await expect(restore.first()).toHaveAccessibleName(`Restore ${long}`);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
		true
	);
	await deleted(page).getByRole('button', { name: 'Show all 7' }).click();
	await expect(restore).toHaveCount(7);

	await restore.first().click();
	await expect(restore).toHaveCount(6);
	await expect(restore.first()).toBeFocused();
	await restore.last().click();
	await expect(restore).toHaveCount(5);
	await expect(restore.last()).toBeFocused();
});

test("a tool's deletion is undone from its conversation, itself deleted then restored", async ({
	page,
	context,
	account
}) => {
	void account;
	await seedLifts(context.request);
	const token = await mint(context.request, 'Claude Code');
	const listed = await rpc(context.request, token, 'list_bases', {});
	const { bases } = JSON.parse(listed.content[0].text) as {
		bases: { id: string; tables: { id: string }[] }[];
	};
	const [base] = bases;
	const last = await rpc(context.request, token, 'delete', { base: base.id, id: base.id });
	expect(last.isError).toBe(true);
	expect(last.content[0].text).toContain('last base');
	await rpc(context.request, token, 'delete', { base: base.id, id: base.tables[0].id });

	await page.goto('/app');
	await expectListed(page, 'Lifts', 0);
	await openAsk(page);
	await askPanel(page).getByRole('button', { name: 'History' }).click();
	await askPanel(page).getByRole('button', { name: 'Delete Claude Code' }).click();
	await expect(page.getByText('Thread deleted')).toBeVisible();
	await expect
		.poll(async () => await (await context.request.get('/api/ai/threads')).json())
		.toEqual([]);

	await page.goto('/app/settings');
	await expect(deleted(page)).toContainText(/Claude Code\s*Thread, kept until /u);
	await deleted(page).getByRole('button', { name: 'Restore Claude Code' }).click();
	await expect(deleted(page).getByText('Claude Code')).toHaveCount(0);

	await page.goto('/app');
	await openAsk(page);
	await askPanel(page).getByRole('button', { name: 'History' }).click();
	await askPanel(page)
		.getByRole('button', { name: /^Claude Code/u })
		.click();
	await askPanel(page).getByTestId('change').getByRole('button', { name: 'Undo' }).click();
	await page.goto('/app');
	await expectListed(page, 'Lifts');
});

test('the last base offers no Delete', async ({ page, context, account }) => {
	void account;
	await seedLifts(context.request);
	await page.goto('/app');
	const remove =
		test.info().project.name === 'phone'
			? page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true })
			: page.getByRole('menuitem', { name: 'Delete', exact: true });
	const rename = page.getByRole(test.info().project.name === 'phone' ? 'button' : 'menuitem', {
		name: 'Rename',
		exact: true
	});
	const openBase = async (): Promise<void> => {
		await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
		if (test.info().project.name !== 'phone') {
			await page.getByRole('menuitem', { name: 'Gym' }).click();
		}
		await expect(rename.first()).toBeVisible();
	};
	await openBase();
	await expect(remove).toHaveCount(0);
	await page.goto('/app');

	await homeMenu(page, 'New base');
	const dialog = page.getByRole('dialog', { name: 'New base' });
	await dialog.getByRole('textbox').fill('Money');
	await dialog.getByRole('textbox').press('Enter');
	await expect(dialog).toBeHidden();
	await openBase();
	await expect(remove.first()).toBeVisible();
});

test.describe('in fr-FR', () => {
	test.use({ locale: 'fr-FR' });

	test('the list reads in French', async ({ page, context, account }) => {
		void account;
		const ids = await seed(context.request, (ws, commit) => {
			const base = createBase(ws, 'Sport');
			commit(base.changes);
			const table = createTable(ws, base.id, 'Séries', [{ name: 'Nom', type: 'text' }], () =>
				defaultViews(names.fr)
			);
			commit(table.changes);
			return { base: base.id, id: table.id };
		});
		await rpc(context.request, await mint(context.request), 'delete', ids);
		await page.goto('/app/settings');
		const list = deleted(page, 'Supprimés récemment');
		await expect(list).toContainText(/Table, 0 ligne, supprimée le \d/u);
		await list.getByRole('button', { name: 'Restaurer Séries' }).click();
		await expect(page.getByText('«\u00a0Séries\u00a0» restaurée')).toBeVisible();
	});
});
