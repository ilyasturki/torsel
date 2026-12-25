import type { BrowserContext, Locator, Page } from '@playwright/test';

import type { ConnectorSpec } from '../../src/lib/core/connector.ts';
import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import type { Value } from '../../src/lib/core/model.ts';
import names from '../../src/lib/i18n/names.ts';
import { saveConnector } from '../../src/lib/server/connectors/store.ts';
import { createDatabase } from '../../src/lib/server/db/client.ts';
import { expect, openAsk, pick, script, seed, tablePath, test, toastButton } from './harness.ts';
import type { Account } from './harness.ts';

const press = (target: Locator): Promise<void> =>
	test.info().project.name === 'phone' ? target.tap() : target.click();

const URL_TEMPLATE = 'https://api.example.com/search?q={{query}}';

const section = (page: Page): Locator =>
	page.locator('section', { has: page.getByRole('heading', { name: 'Connections' }) });

/** A proposal as the assistant leaves one: tried, not yet approved. `id` revises it. */
function propose(account: Account, over: Partial<ConnectorSpec> = {}, id?: string): void {
	const db = createDatabase(test.info().project.metadata.database);
	try {
		const user = db.$client.prepare('select id from users where email = ?').get(account.email) as {
			id: string;
		};
		saveConnector(db, user.id, {
			id,
			spec: {
				name: 'Open Shelves',
				url: URL_TEMPLATE,
				items: null,
				title: 'name',
				subtitle: null,
				values: [],
				auth: { kind: 'none', name: null },
				...over
			},
			secret: null,
			example: 'dune',
			approved: false,
			sample: [{ title: 'Dune Messiah', subtitle: '', values: {} }]
		});
	} finally {
		db.$client.close();
	}
}

async function listed(
	context: BrowserContext
): Promise<{ id: string; name: string; version: number; approved: boolean }[]> {
	const answer = await context.request.get('/api/connectors');
	return (await answer.json()).connectors;
}

test('a connection is tried, saved, renamed and removed by hand', async ({
	page,
	context,
	account
}) => {
	void account;
	// The service itself is outside: only its try is answered here.
	await page.route('**/api/connectors/try', (route) =>
		route.fulfill({
			json: { results: [{ title: 'Dune', subtitle: '1965', values: {} }], paths: ['name'] }
		})
	);
	await page.goto('/app/settings');
	const here = section(page);

	await press(here.getByRole('button', { name: 'Add a connection' }));
	const form = here.getByTestId('connection-form');
	await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Open Shelves');
	await form
		.getByRole('textbox', { name: 'Search address' })
		.fill('http://api.example.com/?q={{query}}');
	await form.getByRole('textbox', { name: 'Result name' }).fill('name');
	await press(form.getByRole('button', { name: 'Save' }));
	await expect(form.getByRole('alert')).toContainText('https');
	expect(await listed(context)).toEqual([]);

	await form.getByRole('textbox', { name: 'Search address' }).fill(URL_TEMPLATE);
	await form.getByRole('textbox', { name: 'Word to try' }).fill('dune');
	await press(form.getByRole('button', { name: 'Try' }));
	await expect(form.getByText('Dune', { exact: true })).toBeVisible();
	await press(form.getByRole('button', { name: 'Save' }));

	const row = here.getByTestId('connection');
	await expect(row).toContainText('Open Shelves');
	await expect(row).toContainText('api.example.com');

	await press(row.getByRole('button', { name: 'Edit' }));
	await form.getByRole('textbox', { name: 'Name', exact: true }).fill('My Shelves');
	await press(form.getByRole('button', { name: 'Save' }));
	await expect(row).toContainText('My Shelves');
	await page.reload();
	await expect(row).toContainText('My Shelves');

	await press(row.getByRole('button', { name: 'Remove' }));
	await expect(row).toHaveCount(0);
	expect(await listed(context)).toEqual([]);

	await press(toastButton(page, 'Undo'));
	await expect(row).toContainText('My Shelves');
	expect((await listed(context)).map(({ name }) => name)).toEqual(['My Shelves']);
});

test('a key too short to show an ending just says it is kept', async ({
	page,
	context,
	account
}) => {
	void account;
	const saved = await context.request.post('/api/connectors', {
		data: {
			spec: {
				name: 'Open Shelves',
				url: URL_TEMPLATE,
				title: 'name',
				auth: { kind: 'bearer' }
			},
			secret: 'abcd1234'
		}
	});
	expect(saved.status()).toBe(201);
	await page.goto('/app/settings');
	const here = section(page);
	await press(here.getByTestId('connection').getByRole('button', { name: 'Edit' }));

	await expect(here.getByLabel('Key', { exact: true }).last()).toHaveAttribute(
		'placeholder',
		'Kept'
	);
});

test('a proposal shows what it would send and works only once approved', async ({
	page,
	context,
	account
}) => {
	propose(account);
	const [waiting] = await listed(context);
	expect(waiting.approved).toBe(false);
	await page.goto('/app/settings');

	const card = section(page).getByTestId('connection-ask');
	await expect(card).toContainText('api.example.com');
	await expect(card).toContainText('https://api.example.com/search?q=dune');
	await expect(card).toContainText('Dune Messiah');
	await press(card.getByRole('button', { name: 'Approve' }));

	await expect(card).toHaveCount(0);
	expect((await listed(context))[0].approved).toBe(true);
});

test('a key tried on a proposal is tried again once the proposal is revised', async ({
	page,
	context,
	account
}) => {
	const keyed: Partial<ConnectorSpec> = { auth: { kind: 'bearer', name: null } };
	propose(account, keyed);
	const [waiting] = await listed(context);
	await page.route('**/api/connectors/try', (route) =>
		route.fulfill({
			json: { results: [{ title: 'Dune', subtitle: '', values: {} }], paths: ['name'] }
		})
	);
	await page.goto('/app/settings');
	const card = section(page).getByTestId('connection-ask');
	await card.getByLabel('Key', { exact: true }).fill('sk-typed');
	await press(card.getByRole('button', { name: 'Try' }));
	await expect(card.getByRole('button', { name: 'Approve' })).toBeVisible();

	propose(account, { ...keyed, url: 'https://other.example.net/?q={{query}}' }, waiting.id);
	await press(card.getByRole('button', { name: 'Approve' }));

	await expect(card).toContainText('other.example.net');
	await expect(card.getByRole('button', { name: 'Try' })).toBeVisible();
	await expect(card.getByText('Dune', { exact: true })).toHaveCount(0);
	expect((await listed(context))[0].approved).toBe(false);
});

test('a field whose connection was removed says so and offers to choose again', async ({
	page,
	context,
	account
}) => {
	propose(account);
	const [waiting] = await listed(context);
	await context.request.patch(`/api/connectors/${waiting.id}`, {
		data: { approve: waiting.version }
	});
	const table = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Reading');
		commit(base.changes);
		const made = createTable(ws, base.id, 'Books', [{ name: 'Title', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(made.changes);
		const lookup = { provider: waiting.id, near: null, map: {} };
		commit(updateRecord(ws, made.fieldIds[0], { lookup: lookup as unknown as Value }));
		commit(insertRows(ws, made.id, [{ [made.fieldIds[0]]: 'Emma' }]).changes);
		return made.id;
	});
	expect(
		(await context.request.delete(`/api/connectors/${waiting.id}`, { data: {} })).status()
	).toBe(204);
	const refused: number[] = [];
	page.on('response', (response) => {
		if (response.url().includes('/api/lookup') && !response.ok()) refused.push(response.status());
	});

	await page.goto(tablePath(table));
	// A phone edits in the row's sheet, a desk in the cell.
	if (test.info().project.name === 'phone')
		await page.locator('[data-row]').getByRole('button').tap();
	else await page.getByRole('gridcell', { name: 'Emma', exact: true }).dblclick();
	await page.getByRole('combobox', { name: 'Title' }).fill('Dune');
	const list = page.getByRole('listbox', { name: 'Title' });
	await expect(list.getByRole('group', { name: 'This connection is gone' })).toBeVisible();
	await page.screenshot({ path: test.info().outputPath('gone-typing.png') });
	await press(list.getByRole('option', { name: 'Choose again' }));

	const sheet = page.getByRole('dialog', { name: 'Title' });
	const choice = sheet.getByRole('combobox', { name: 'Suggestions' });
	await expect(choice).toHaveValue('This connection is gone');
	await page.screenshot({ path: test.info().outputPath('gone-settings.png') });
	await pick(choice, 'Addresses');
	await expect(choice).toHaveValue('Addresses');
	expect(refused).toEqual([]);
});

test('a change card names the connected service after a reload', async ({
	page,
	context,
	account
}) => {
	propose(account);
	const [waiting] = await listed(context);
	const approved = await context.request.patch(`/api/connectors/${waiting.id}`, {
		data: { approve: waiting.version }
	});
	expect(approved.ok()).toBe(true);
	const table = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Reading');
		commit(base.changes);
		const made = createTable(ws, base.id, 'Books', [{ name: 'Title', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(made.changes);
		return made.id;
	});
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_look',
					name: 'update_field',
					input: {
						base: 'Reading',
						table: 'Books',
						field: 'Title',
						lookup: { provider: waiting.id }
					}
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] }
	]);
	await page.goto(tablePath(table));
	await openAsk(page);
	await page.getByPlaceholder('Ask about your tables').fill(`${key} suggest titles from it`);
	const panel = page.locator('aside[aria-label="Ask"]');
	await panel.getByRole('button', { name: 'Send', exact: true }).click();
	const card = page.getByTestId('thread').getByTestId('change');
	await expect(page.getByTestId('thread').getByText('Done.')).toBeVisible();

	await page.reload();
	await openAsk(page);
	await expect(card).toContainText('Open Shelves');
});
