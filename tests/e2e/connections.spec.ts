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
import type { FakeHit } from './fake-sources.ts';

const press = (target: Locator): Promise<void> =>
	test.info().project.name === 'phone' ? target.tap() : target.click();

const URL_TEMPLATE = 'https://api.example.com/search?q={{query}}';

const section = (page: Page, heading = 'Connections'): Locator =>
	page.locator('section', { has: page.getByRole('heading', { name: heading }) });

const SCREEN = {
	en: {
		locale: 'en-US',
		heading: 'Connections',
		connect: 'Connect an API',
		ask: 'Ask',
		draft: 'Connect Torsel to ',
		send: 'Send',
		addKey: 'Add the key',
		yourKey: 'Your key',
		check: 'Check',
		works: 'Your key works',
		empty: 'For “dune”, the service answered without any result. Your key may be wrong.',
		done: 'Done',
		saved: 'Key saved',
		changes: 'This changes a service already connected.',
		looked: (at: string) =>
			`From now on, what you type is looked up at ${at}, with your saved key.`,
		posted: (at: string) => `From now on, what you type is sent to ${at}, with your saved key.`
	},
	fr: {
		locale: 'fr-FR',
		heading: 'Connexions',
		connect: 'Brancher une API',
		ask: 'Demander',
		draft: 'Connecte Torsel à ',
		send: 'Envoyer',
		addKey: 'Ajouter la clé',
		yourKey: 'Ta clé',
		check: 'Vérifier',
		works: 'Ta clé marche',
		empty: 'Pour « dune », le service a répondu sans aucun résultat. Ta clé est peut-être fausse.',
		done: 'Terminé',
		saved: 'Clé enregistrée',
		changes: 'Modifie un service déjà branché.',
		looked: (at: string) =>
			`Désormais, ce que tu tapes est cherché sur ${at}, avec ta clé enregistrée.`,
		posted: (at: string) =>
			`Désormais, ce que tu tapes est envoyé à ${at}, avec ta clé enregistrée.`
	}
};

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
				body: null,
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

/** What one path of the outside service answers, under an owner of its own. */
async function serve(
	context: BrowserContext,
	path: string,
	need: { header: string; value: string },
	answer: unknown = { results: [{ name: 'Dune' }, { name: 'Dune Messiah' }] }
): Promise<{ url: string; hits: () => Promise<FakeHit[]> }> {
	const sources = process.env.TORSEL_TEST_SOURCES ?? '';
	const owner = `shelf-${crypto.randomUUID()}`;
	const set = await context.request.post(`${sources}/__set?key=${owner}`, {
		data: {
			[path]: {
				type: 'application/json',
				body: JSON.stringify(answer),
				need
			}
		}
	});
	expect(set.ok()).toBe(true);
	return {
		url: `https://service.test/${owner}${path}`,
		hits: async () => (await context.request.get(`${sources}/__hits?key=${owner}`)).json()
	};
}

/** From the settings: the assistant proposes what the person asked for, and they approve its card. */
async function connectByAsking(
	page: Page,
	input: Record<string, unknown>,
	url: string,
	ui = SCREEN.en
) {
	const key = await script(page.request, [
		{ blocks: [{ type: 'tool', id: 'toolu_link', name: 'connect_service', input }] },
		{ blocks: [{ type: 'text', text: 'Approve it on the card.' }] }
	]);
	await page.goto('/app/settings');
	await press(section(page, ui.heading).getByRole('button', { name: ui.connect }));
	const panel = page.locator(`aside[aria-label="${ui.ask}"]`);
	const box = panel.getByRole('textbox');
	await expect(box).toHaveValue(ui.draft);
	await expect(box).toBeFocused();
	await box.pressSequentially(`${url} ${key}`);
	await press(panel.getByRole('button', { name: ui.send, exact: true }));
	await expect(panel.getByText('Approve it on the card.')).toBeVisible();
	return panel.getByTestId('connection-ask');
}

async function books(context: BrowserContext, provider: string): Promise<string> {
	return seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Reading');
		commit(base.changes);
		const made = createTable(ws, base.id, 'Books', [{ name: 'Title', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(made.changes);
		const lookup = { provider, near: null, map: {} };
		commit(updateRecord(ws, made.fieldIds[0], { lookup: lookup as unknown as Value }));
		commit(insertRows(ws, made.id, [{ [made.fieldIds[0]]: 'Emma' }]).changes);
		return made.id;
	});
}

/** Types in the one cell, which `holds` this: a phone edits in the row's sheet, a desk in the cell. */
async function typeTitle(page: Page, table: string, holds: string, text: string): Promise<Locator> {
	await page.goto(tablePath(table));
	if (test.info().project.name === 'phone')
		await page.locator('[data-row]').getByRole('button').tap();
	else await page.getByRole('gridcell', { name: holds, exact: true }).dblclick();
	await page.getByRole('combobox', { name: 'Title' }).fill(text);
	return page.getByRole('listbox', { name: 'Title' });
}

test('a service asked for is approved without its key, which is added from the cell', async ({
	page,
	context,
	account
}) => {
	void account;
	const shelf = await serve(context, '/search', { header: 'x-api-key', value: 'sk-right-key' });
	const card = await connectByAsking(
		page,
		{
			name: 'Open Shelves',
			url: `${shelf.url}?q={{query}}`,
			title: 'name',
			auth: { kind: 'header', name: 'X-Api-Key' },
			try: 'dune'
		},
		`${shelf.url}?q={{query}}`
	);
	await expect(card).toContainText('goes to service.test, with your key');
	await expect(card).not.toContainText('https://');
	await press(card.getByRole('button', { name: 'Approve' }));
	await expect(card).toContainText('Your key is missing');

	const [connector] = await listed(context);
	const table = await books(context, connector.id);
	const list = await typeTitle(page, table, 'Emma', 'Dune');
	await expect(list.getByRole('group', { name: 'Open Shelves' })).toBeVisible();
	await page.screenshot({ path: test.info().outputPath('key-missing-cell.png') });
	await press(list.getByRole('option', { name: /Your key is missing/u }));

	const sheet = page.getByRole('dialog', { name: 'Open Shelves' });
	const key = sheet.getByLabel('Your key');
	await key.fill('sk-wrong-key');
	await press(sheet.getByRole('button', { name: 'Check' }));
	await expect(sheet.getByRole('alert')).toHaveText('The service refuses this key.');
	await expect(key).toHaveValue('sk-wrong-key');
	await key.fill('sk-right-key');
	await press(sheet.getByRole('button', { name: 'Check' }));
	await expect(sheet).toContainText('Your key works');
	await expect(sheet).toContainText('Dune Messiah');
	await press(sheet.getByRole('button', { name: 'Done' }));
	await expect(sheet).toHaveCount(0);

	const again = await typeTitle(page, table, 'Dune', 'Dun');
	await press(again.getByRole('option', { name: 'Dune Messiah' }));
	await page.keyboard.press('Enter');
	await page.reload();
	await expect(page.getByText('Dune Messiah').first()).toBeVisible();

	const answered = JSON.stringify(await listed(context));
	expect(answered).not.toContain('-key');
});

test('a posted search is connected, keyed from the settings, removed and brought back', async ({
	page,
	context,
	account
}) => {
	void account;
	const shelf = await serve(context, '/find', {
		header: 'authorization',
		value: 'Bearer sk-right-key'
	});
	const card = await connectByAsking(
		page,
		{
			name: 'Deep Shelves',
			url: shelf.url,
			body: '{"query":"{{query}}","limit":5}',
			title: 'name',
			auth: { kind: 'bearer' },
			try: 'dune'
		},
		shelf.url
	);
	await expect(card).toContainText('Always sent along: limit 5');
	await expect(card).not.toContainText('{');
	await press(card.getByRole('button', { name: 'Approve' }));
	await expect(card).toContainText('Your key is missing');

	await page.goto('/app/settings');
	const row = section(page).getByTestId('connection');
	await expect(row).toContainText('service.test');
	await expect(row).toContainText('Your key is missing');
	await press(row.getByRole('button', { name: 'Add the key' }));
	const sheet = page.getByRole('dialog', { name: 'Deep Shelves' });
	await sheet.getByLabel('Your key').fill('sk-right-key');
	await press(sheet.getByRole('button', { name: 'Check' }));
	await expect(sheet).toContainText('Your key works');
	await press(sheet.getByRole('button', { name: 'Done' }));
	await expect(row).toContainText('Key saved');
	await expect(row.getByRole('button', { name: 'Change the key' })).toBeVisible();
	const posted = (await shelf.hits()).at(-1);
	expect(JSON.parse(posted?.body ?? '{}')).toEqual({ query: 'dune', limit: 5 });

	await press(row.getByRole('button', { name: 'Remove' }));
	await expect(row).toHaveCount(0);
	expect(await listed(context)).toEqual([]);
	await press(toastButton(page, 'Undo'));
	await expect(row).toContainText('Key saved');
});

test('a proposal shows what it would send and works only once approved', async ({
	page,
	context,
	account
}) => {
	propose(account, { url: 'https://api.example.com/search?q={{query}}&lang=fr' });
	const [waiting] = await listed(context);
	expect(waiting.approved).toBe(false);
	await page.goto('/app/settings');

	const card = section(page).getByTestId('connection-ask');
	await expect(card).toContainText('goes to api.example.com.');
	await expect(card).toContainText('Always sent along: lang fr');
	await expect(card).toContainText('Dune Messiah');
	await press(card.getByRole('button', { name: 'Approve' }));

	await expect(card).toHaveCount(0);
	expect((await listed(context))[0].approved).toBe(true);
});

test('a key is never sent where a proposal revised meanwhile would take it', async ({
	page,
	context,
	account
}) => {
	const keyed: Partial<ConnectorSpec> = { auth: { kind: 'bearer', name: null } };
	const shelf = await serve(context, '/search', {
		header: 'authorization',
		value: 'Bearer sk-right-key'
	});
	const other = await serve(context, '/other', { header: 'authorization', value: 'none' });
	propose(account, { ...keyed, url: `${shelf.url}?q={{query}}` });
	const [waiting] = await listed(context);
	await context.request.patch(`/api/connectors/${waiting.id}`, {
		data: { approve: waiting.version }
	});
	await page.goto('/app/settings');
	await press(section(page).getByRole('button', { name: 'Add the key' }));
	const sheet = page.getByRole('dialog', { name: 'Open Shelves' });
	await sheet.getByLabel('Your key').fill('sk-right-key');

	propose(account, { ...keyed, url: `${other.url}?q={{query}}` }, waiting.id);
	await press(sheet.getByRole('button', { name: 'Check' }));

	await expect(sheet.getByRole('alert')).toContainText('changed meanwhile');
	expect(await other.hits()).toEqual([]);
	expect(await shelf.hits()).toEqual([]);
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
	await page.getByPlaceholder('Ask, log, fix').fill(`${key} suggest titles from it`);
	const panel = page.locator('aside[aria-label="Ask"]');
	await panel.getByRole('button', { name: 'Send', exact: true }).click();
	const card = page.getByTestId('thread').getByTestId('change');
	await expect(page.getByTestId('thread').getByText('Done.')).toBeVisible();

	await page.reload();
	await openAsk(page);
	await expect(card).toContainText('Open Shelves');
});

test('a key check still running never lands on the sheet of another service', async ({
	page,
	context,
	account
}) => {
	const bearer = { auth: { kind: 'bearer' as const, name: null } };
	propose(account, { name: 'First Shelves', ...bearer });
	propose(account, { name: 'Other Shelves', ...bearer });
	for (const { id, version } of await listed(context)) {
		await context.request.patch(`/api/connectors/${id}`, { data: { approve: version } });
	}
	const held = Promise.withResolvers<void>();
	await page.route('**/api/connectors/*/key', async (route) => {
		await held.promise;
		await route.fulfill({ status: 422, json: { problem: 'auth', message: 'Refused' } });
	});
	await page.goto('/app/settings');
	const rows = section(page).getByTestId('connection');

	await press(
		rows.filter({ hasText: 'First Shelves' }).getByRole('button', { name: 'Add the key' })
	);
	const first = page.getByRole('dialog', { name: 'First Shelves' });
	await first.getByLabel('Your key').fill('sk-first-key');
	await press(first.getByRole('button', { name: 'Check' }));
	await page.keyboard.press('Escape');
	await expect(first).toHaveCount(0);
	await press(
		rows.filter({ hasText: 'Other Shelves' }).getByRole('button', { name: 'Add the key' })
	);
	const other = page.getByRole('dialog', { name: 'Other Shelves' });
	await other.getByLabel('Your key').fill('sk-other-key');
	const reread = page.waitForResponse('**/api/connectors');
	held.resolve();
	await reread;

	await expect(other.getByRole('button', { name: 'Check' })).toBeEnabled();
	await expect(other.getByRole('alert')).toBeEmpty();
	await expect(other.getByLabel('Your key')).toHaveValue('sk-other-key');
});

test('asking to connect brings the box back from the thread list, keeping what was typed', async ({
	page,
	account
}) => {
	void account;
	await page.goto('/app/settings');
	const connect = section(page).getByRole('button', { name: 'Connect an API' });
	const panel = page.locator('aside[aria-label="Ask"]');
	const box = panel.getByRole('textbox');
	await press(connect);
	await box.fill('Half a thought');
	await press(panel.getByTestId('thread-title'));
	await expect(box).toHaveCount(0);
	if (test.info().project.name === 'phone') await page.keyboard.press('Escape');
	await press(connect);

	await expect(box).toHaveValue('Half a thought\nConnect Torsel to ');
});

for (const [language, ui] of Object.entries(SCREEN)) {
	test.describe(`in ${language}`, () => {
		test.use({ locale: ui.locale });

		test('a key that brings no result is never said to work, and is kept', async ({
			page,
			context,
			account
		}) => {
			const shelf = await serve(
				context,
				'/search',
				{ header: 'authorization', value: 'Bearer sk-wrong-key' },
				{ results: [], message: 'Invalid API key' }
			);
			propose(account, {
				url: `${shelf.url}?q={{query}}`,
				auth: { kind: 'bearer', name: null }
			});
			const [waiting] = await listed(context);
			await context.request.patch(`/api/connectors/${waiting.id}`, {
				data: { approve: waiting.version }
			});
			await page.goto('/app/settings');
			await press(section(page, ui.heading).getByRole('button', { name: ui.addKey }));
			const sheet = page.getByRole('dialog', { name: 'Open Shelves' });
			await sheet.getByLabel(ui.yourKey).fill('sk-wrong-key');
			await press(sheet.getByRole('button', { name: ui.check }));
			await expect(sheet.getByRole('status')).toBeVisible();
			await page.screenshot({ path: test.info().outputPath('sheet-empty.png') });

			await expect(sheet.getByRole('status')).toHaveText(ui.empty);
			await expect(sheet).not.toContainText(ui.works);
			await press(sheet.getByRole('button', { name: ui.done }));
			await expect(section(page, ui.heading).getByTestId('connection')).toContainText(ui.saved);
		});

		test('a connected service the assistant changes says so, and where the saved key goes', async ({
			page,
			context,
			account
		}) => {
			const shelf = await serve(context, '/search', {
				header: 'authorization',
				value: 'Bearer sk-right-key'
			});
			const auth = { kind: 'bearer' as const, name: null };
			propose(account, { url: `${shelf.url}?q={{query}}`, auth });
			const [waiting] = await listed(context);
			await context.request.patch(`/api/connectors/${waiting.id}`, {
				data: { approve: waiting.version }
			});
			const keyed = await context.request.post(`/api/connectors/${waiting.id}/key`, {
				data: { version: waiting.version + 1, secret: 'sk-right-key' }
			});
			expect(keyed.ok()).toBe(true);

			const moved = shelf.url.replace('/search', '/elsewhere');
			const asked = moved.replace('https://', '');
			const change = { id: waiting.id, name: 'Open Shelves', title: 'name', try: 'dune' };
			const card = await connectByAsking(
				page,
				{ ...change, auth: { kind: 'bearer' }, url: `${moved}?q={{query}}` },
				moved,
				ui
			);
			await expect(card).toBeVisible();
			await page.screenshot({ path: test.info().outputPath('card-change.png') });
			await expect(card).toContainText(ui.changes);
			await expect(card).toContainText(ui.looked(asked));

			// Changed again before any yes: still a change, now posted.
			propose(account, { url: moved, body: '{"q":"{{query}}"}', auth }, waiting.id);
			await page.reload();
			const row = section(page, ui.heading).getByTestId('connection-ask');
			await expect(row).toContainText(ui.changes);
			await expect(row).toContainText(ui.posted(asked));
		});
	});
}
