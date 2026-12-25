import type { BrowserContext, Locator, Page } from '@playwright/test';

import { saveConnector } from '../../src/lib/server/connectors/store.ts';
import { createDatabase } from '../../src/lib/server/db/client.ts';
import { expect, test } from './harness.ts';
import type { Account } from './harness.ts';

const press = (target: Locator): Promise<void> =>
	test.info().project.name === 'phone' ? target.tap() : target.click();

const URL_TEMPLATE = 'https://api.example.com/search?q={{query}}';

const section = (page: Page): Locator =>
	page.locator('section', { has: page.getByRole('heading', { name: 'Connections' }) });

/** A proposal as the assistant leaves one: tried, not yet approved. */
function propose(account: Account): void {
	const db = createDatabase(test.info().project.metadata.database);
	try {
		const { id } = db.$client
			.prepare('select id from users where email = ?')
			.get(account.email) as { id: string };
		saveConnector(db, id, {
			spec: {
				name: 'Open Shelves',
				url: URL_TEMPLATE,
				items: null,
				title: 'name',
				subtitle: null,
				values: [],
				auth: { kind: 'none', name: null }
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

async function listed(context: BrowserContext): Promise<{ name: string; approved: boolean }[]> {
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
