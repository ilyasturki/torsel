import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import { createBase, createTable, defaultViews, insertRows } from '../../src/lib/core/actions.ts';
import {
	act,
	newConversation,
	expect,
	mint,
	openAsk as tapAsk,
	openTable,
	rpc,
	script,
	seed,
	tablePath,
	test,
	cell,
	expectColumns
} from './harness.ts';

const FAKE = process.env.TORSEL_TEST_FAKE ?? '';

type Seen = {
	requests: { messages: { role: string; content: unknown }[]; body: Record<string, unknown> }[];
	aborted: number;
	titles: Record<string, unknown>[];
};

async function seen(request: APIRequestContext, key: string): Promise<Seen> {
	return (await request.get(`${FAKE}/__seen?key=${key}`)).json();
}

/** What the model was told last: the person's message with its note, as JSON. */
async function lastTold(request: APIRequestContext, key: string): Promise<string> {
	const { requests } = await seen(request, key);
	return JSON.stringify(requests.at(-1)?.messages.at(-1));
}

function seedLifts(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [exercise, reps, kg] = table.fieldIds;
		const rows = insertRows(ws, table.id, [
			{ [exercise]: 'Bench', [reps]: 8, [kg]: 80 },
			{ [exercise]: 'Squat', [reps]: 5, [kg]: 100 }
		]);
		commit(rows.changes);
		return { base: base.id, table: table.id, rows: rows.ids, fields: table.fieldIds };
	});
}

const panel = (page: Page): Locator => page.locator('aside[aria-label="Ask"]');

const thread = (page: Page): Locator => page.getByTestId('thread');

const composer = (page: Page): Locator => page.getByPlaceholder('Ask, log, fix');

const cards = (page: Page): Locator => thread(page).getByTestId('change');

const isPhone = (): boolean => test.info().project.name === 'phone';

async function openAsk(page: Page): Promise<void> {
	if (!(await panel(page).isVisible())) {
		await tapAsk(page);
	}
}

async function ask(page: Page, text: string): Promise<void> {
	await openAsk(page);
	await composer(page).fill(text);
	await panel(page).getByRole('button', { name: 'Send', exact: true }).click();
}

/** On a phone the panel covers the table: what a spec reads in the grid needs it closed. */
async function seeTable(page: Page): Promise<void> {
	if (isPhone() && (await panel(page).isVisible())) {
		await panel(page).getByRole('button', { name: 'Close' }).click();
	}
}

test('every change applies at once, shows its before and after, and undoes alone or with its turn', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table, rows, fields } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_add',
					name: 'add_rows',
					input: {
						base: 'Tables',
						table: 'Lifts',
						rows: [{ Exercise: 'Deadlift', Reps: 3, Kg: 140 }]
					}
				},
				{
					type: 'tool',
					id: 'toolu_edit',
					name: 'update_rows',
					input: { base: 'Tables', table: 'Lifts', updates: [{ id: rows[1], values: { Kg: 110 } }] }
				},
				{
					type: 'tool',
					id: 'toolu_drop',
					name: 'delete',
					input: { base: 'Tables', id: fields[1] }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] },
		{ blocks: [{ type: 'text', text: 'Noted.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} log a deadlift, squat was 110, and drop reps`);

	await expect(thread(page).getByText('Done.')).toBeVisible();
	await expect(cards(page)).toHaveCount(3);
	const [added, edited, dropped] = [cards(page).nth(0), cards(page).nth(1), cards(page).nth(2)];
	await expect(added).toContainText('Add 1 row to Lifts');
	await expect(added).toContainText('Deadlift');
	await expect(edited).toContainText('Squat · Kg');
	await expect(edited.locator('.line-through')).toHaveText('100');
	await expect(edited).toContainText('110');
	await expect(dropped).toContainText('Delete field "Reps"');
	await expect(dropped).toContainText('8');
	await expect(thread(page).getByText('Applied')).toHaveCount(0);

	await seeTable(page);
	await expect(page.getByText('3 rows')).toBeVisible();
	await expect(cell(page, '110')).toBeVisible();
	await expectColumns(page, [], ['Reps']);

	await openAsk(page);
	await edited.getByRole('button', { name: 'Undo' }).click();
	await expect(edited).toHaveAttribute('data-status', 'undone');
	await expect(edited.getByRole('button', { name: 'Redo' })).toBeVisible();
	await seeTable(page);
	await expect(cell(page, '100')).toBeVisible();

	await openAsk(page);
	await thread(page).getByRole('button', { name: 'Undo all' }).click();
	await expect(cards(page).locator('[data-status="undone"]')).toHaveCount(0);
	await expect(thread(page).locator('[data-status="undone"]')).toHaveCount(3);
	await seeTable(page);
	await expect(page.getByText('2 rows')).toBeVisible();
	await expectColumns(page, ['Reps']);

	await openAsk(page);
	await thread(page).getByRole('button', { name: 'Redo all' }).click();
	await expect(thread(page).locator('[data-status="applied"]')).toHaveCount(3);
	await added.getByRole('button', { name: 'Undo' }).click();

	await ask(page, `${key} what changed`);
	await expect(thread(page).getByText('Noted.')).toBeVisible();
	const told = await lastTold(context.request, key);
	expect(told).toContain('Undone by the person since your last reply');
	expect(told).toContain('- Add 1 row to Lifts.');
	expect(told).not.toContain('Change 1 row');
});

test('a card puts what the rows share on one line and shows every value typed', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_sets',
					name: 'add_rows',
					input: {
						base: 'Tables',
						table: 'Lifts',
						rows: [
							{ Exercise: 'Bench press declined', Reps: 10, Kg: 72 },
							{ Exercise: 'Bench press declined', Reps: 8, Kg: 77.5 },
							{ Exercise: 'Bench press declined', Reps: 6, Kg: 80 }
						]
					}
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} log three sets`);
	await expect(thread(page).getByText('Done.')).toBeVisible();

	const card = cards(page).first();
	await expect(card.getByText('Bench press declined')).toHaveCount(1);
	await expect(card.getByRole('columnheader')).toHaveText(['Reps', 'Kg']);
	for (const typed of ['10', '72', '77.5', '6', '80']) {
		await expect(card.getByRole('cell', { name: typed, exact: true })).toBeInViewport({
			ratio: 1
		});
	}
	const box = await card.boundingBox();
	const scroller = await card.locator('.overflow-x-auto').evaluate((node) => ({
		scroll: node.scrollWidth,
		client: node.clientWidth
	}));
	expect(scroller.scroll).toBeLessThanOrEqual(scroller.client);
	expect(box?.width ?? 0).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});

test('the assistant downloads a table as CSV, as the table menu does', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [{ type: 'tool', id: 'toolu_csv', name: 'export_table', input: { table: 'Lifts' } }]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] }
	]);
	await page.goto(tablePath(table));
	const downloading = page.waitForEvent('download');
	await ask(page, `${key} give me lifts as a csv`);
	const download = await downloading;
	expect(download.suggestedFilename()).toBe('Lifts.csv');
	const text = (await (await download.createReadStream()).toArray()).join('');
	expect(text).toContain('Exercise,Reps,Kg');
	expect(text).toContain('Squat,5,100');
	await expect(cards(page)).toHaveCount(0);
});

test('the request says what is on screen, and the assistant can open what it made', async ({
	page,
	context,
	account
}) => {
	test.skip(isPhone(), 'selecting a range takes a keyboard');
	void account;
	const { table, rows } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_table',
					name: 'create_table',
					input: { name: 'Movies', fields: [{ name: 'Title', type: 'text' }] }
				}
			]
		},
		{ blocks: [{ type: 'tool', id: 'toolu_open', name: 'open', input: { table: 'Movies' } }] },
		{ blocks: [{ type: 'text', text: 'Ready.' }] },
		{ blocks: [{ type: 'text', text: 'Settings it is.' }] }
	]);
	await page.goto(tablePath(table));
	await page.getByRole('gridcell', { name: 'Bench' }).click();
	await page.getByRole('gridcell', { name: '5', exact: true }).click({ modifiers: ['Shift'] });
	await openAsk(page);
	await expect(page.getByTestId('context')).toHaveText('2 rows');

	await ask(page, `${key} a table for movies`);
	await expect(thread(page).getByText('Ready.')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();

	const { requests } = await seen(context.request, key);
	const note = JSON.stringify(requests[0].messages.at(-1));
	expect(note).toContain(`Screen: table \\"Lifts\\" (${table})`);
	expect(note).toContain('Exercise (');
	expect(note).toContain('Selected: 2 rows, in Exercise, Reps.');
	expect(note).toContain(`- ${rows[0]}: {\\"Exercise\\":\\"Bench\\",\\"Reps\\":8}`);
	expect(note).toMatch(/Today: \d{4}-\d{2}-\d{2}\./u);
	expect(note).toContain('a number as \\"12,345.5\\"');
	expect(JSON.stringify(requests[0].body.system)).not.toContain(table);

	await page.goto('/app/settings');
	await ask(page, `${key} anything here`);
	await expect(thread(page).getByText('Settings it is.')).toBeVisible();
	expect(await lastTold(context.request, key)).toContain('Screen: the settings page');
});

test('a screen the assistant opens on a phone keeps its last sentence at the foot', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_table',
					name: 'create_table',
					input: {
						name: 'Movies to watch before the summer ends',
						fields: [{ name: 'Title', type: 'text' }]
					}
				}
			]
		},
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_open',
					name: 'open',
					input: { table: 'Movies to watch before the summer ends' }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Your **Movies** table is ready. Add a film below.' }] },
		{ blocks: [{ type: 'tool', id: 'toolu_back', name: 'open', input: { table: 'Lifts' } }] },
		{ blocks: [{ type: 'text', text: 'Here are your lifts.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} a table for movies`);
	await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();
	const bar = page.getByTestId('answer-bar');
	if (!isPhone()) {
		await expect(thread(page).getByText('Add a film below.')).toBeVisible();
		await expect(bar).toHaveCount(0);
		return;
	}
	await expect(panel(page)).toBeHidden();
	await expect(bar).toContainText('Add a film below.');
	await expect(bar).not.toContainText('table is ready');

	await bar.getByRole('button', { name: /Add a film below/u }).click();
	await expect(thread(page).getByText('table is ready')).toBeVisible();
	await panel(page).getByRole('button', { name: 'Close' }).click();
	await expect(bar).toBeVisible();

	await page.getByRole('combobox', { name: 'Title' }).fill('Alien');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(bar).toHaveCount(0);

	await ask(page, `${key} show my lifts`);
	await expect(bar).toContainText('Here are your lifts.');
	await bar.getByRole('button', { name: 'Dismiss' }).click();
	await expect(bar).toHaveCount(0);
});

test('a tracker the assistant makes opens on its form, dated by itself', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_table',
					name: 'create_table',
					input: {
						name: 'Calories',
						fields: [
							{ name: 'Food', type: 'text' },
							{ name: 'Calories', type: 'number' },
							{ name: 'Date', type: 'date' }
						]
					}
				}
			]
		},
		{ blocks: [{ type: 'tool', id: 'toolu_open', name: 'open', input: { table: 'Calories' } }] },
		{ blocks: [{ type: 'text', text: 'Type what you ate.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} I want to track my calories`);

	const add = page.getByRole('button', { name: 'Add', exact: true });
	await expect(add).toBeVisible();
	await expect(page.getByRole('gridcell')).toHaveCount(0);
	await expect(isPhone() ? page.getByTestId('answer-bar') : thread(page)).toContainText(
		'Type what you ate.'
	);

	await page.getByRole('combobox', { name: 'Food' }).fill('Burger');
	await page.getByRole('textbox', { name: 'Calories' }).fill('650');
	await add.click();
	await expect(add).toBeDisabled();
	const today = new Date().toISOString().slice(0, 10);
	await expect
		.poll(async () => {
			const answered = await context.request.post('/api/sync', {
				data: { watermark: 0, push: [] }
			});
			const { records } = (await answered.json()) as { records: { data: object }[] };
			return records.map((rec) => Object.values(rec.data));
		})
		.toContainEqual(expect.arrayContaining(['Burger', 650, today]));
});

test('past conversations list by title and date, rename, delete, and reopen where they were', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{ blocks: [{ type: 'text', text: 'First answer.' }] },
		{ blocks: [{ type: 'text', text: 'Second answer.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} first question`);
	await expect(thread(page).getByText('First answer.')).toBeVisible();

	await newConversation(panel(page));
	await expect(thread(page).getByText('First answer.')).toHaveCount(0);
	await ask(page, `${key} second question`);
	await expect(thread(page).getByText('Second answer.')).toBeVisible();

	await panel(page).getByTestId('thread-title').click();
	const list = panel(page).getByRole('list', { name: 'Threads' });
	await expect(list.getByRole('listitem')).toHaveCount(2);
	await expect(list.getByRole('listitem').first()).toContainText('second question');

	const first = list.getByRole('listitem').filter({ hasText: 'first question' });
	const second = list.getByRole('listitem').filter({ hasText: 'second question' });
	await act(page, first, first.getByRole('button', { name: /^Rename/u }), 'Rename');
	await panel(page).getByLabel('Thread name').fill('Squat plan');
	await panel(page).getByLabel('Thread name').press('Enter');
	await expect(list.getByText('Squat plan')).toBeVisible();

	await act(page, second, second.getByRole('button', { name: /^Delete/u }), 'Delete');
	await expect(list.getByRole('listitem')).toHaveCount(1);
	await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect(list.getByRole('listitem')).toHaveCount(2);
	await act(page, second, second.getByRole('button', { name: /^Delete/u }), 'Delete');
	await expect(list.getByRole('listitem')).toHaveCount(1);

	await page.reload();
	await expect
		.poll(async () => (await (await context.request.get('/api/ai/threads')).json()).length)
		.toBe(1);
	await openAsk(page);
	await panel(page).getByTestId('thread-title').click();
	await list.getByRole('button', { name: /^Squat plan/u }).click();
	await expect(thread(page).getByText('First answer.')).toBeVisible();
	await expect(panel(page).getByText('Squat plan')).toBeVisible();
});

test('a new conversation gets a short title beside its first reply, never holding it', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(
		context.request,
		[{ blocks: [{ type: 'text', text: 'Done.' }] }, { blocks: [{ type: 'text', text: 'Again.' }] }],
		{ title: 'Bench press sets', hold: true }
	);
	await page.goto(tablePath(table));
	await ask(page, `${key} log 3x10 at 72 on bench press`);

	await expect(thread(page).getByText('Done.')).toBeVisible();
	await expect(panel(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible();
	const header = panel(page).getByTestId('thread-title');
	await expect(header).not.toHaveText('Bench press sets');

	await context.request.post(`${FAKE}/__release-title?key=${key}`);
	await expect(header).toHaveText('Bench press sets');
	expect(await header.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
	const { titles, requests } = await seen(context.request, key);
	expect(requests).toHaveLength(1);
	expect(titles).toHaveLength(1);
	expect(titles[0].model).toBe('claude-haiku-5-5');
	expect(JSON.stringify(titles[0].messages)).toContain('<screen>On Lifts');

	await ask(page, `${key} again`);
	await expect(thread(page).getByText('Again.')).toBeVisible();
	expect((await seen(context.request, key)).titles).toHaveLength(1);
	await panel(page).getByTestId('thread-title').click();
	await expect(
		panel(page).getByRole('list', { name: 'Threads' }).getByText('Bench press sets')
	).toBeVisible();
});

test('a conversation the person renamed keeps their name when the title lands after', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [{ blocks: [{ type: 'text', text: 'Done.' }] }], {
		title: 'Generated name',
		hold: true
	});
	await page.goto(tablePath(table));
	await ask(page, `${key} plan my squats`);
	await expect(thread(page).getByText('Done.')).toBeVisible();

	await panel(page).getByTestId('thread-title').click();
	const list = panel(page).getByRole('list', { name: 'Threads' });
	const listed = list.getByRole('listitem');
	await act(page, listed, listed.getByRole('button', { name: /^Rename/u }), 'Rename');
	await panel(page).getByLabel('Thread name').fill('Squat plan');
	await panel(page).getByLabel('Thread name').press('Enter');
	await expect(list.getByText('Squat plan')).toBeVisible();

	await context.request.post(`${FAKE}/__release-title?key=${key}`);
	await expect.poll(async () => (await seen(context.request, key)).titles.length).toBe(1);
	await expect
		.poll(async () => (await (await context.request.get('/api/ai/threads')).json())[0].title)
		.toBe('Squat plan');
	await panel(page).getByTestId('thread-title').click();
	await expect(panel(page).getByTestId('thread-title')).toHaveText('Squat plan');
});

test('a title call that fails leaves the first message, cut to fit', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [{ blocks: [{ type: 'text', text: 'Done.' }] }], {
		fail: true
	});
	await page.goto(tablePath(table));
	await ask(page, `${key} every morning pull my weight`);
	await expect(thread(page).getByText('Done.')).toBeVisible();
	const [listed] = await (await context.request.get('/api/ai/threads')).json();
	expect(listed.title.length).toBeLessThanOrEqual(32);
	expect(listed.title).not.toContain('…');
});

test("a connected tool's changes show in its own conversation, each one undone from there", async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const token = await mint(context.request, 'Claude Code');
	expect(
		await rpc(context.request, token, 'add_rows', {
			base: 'Tables',
			table: 'Lifts',
			rows: [{ Exercise: 'Deadlift', Reps: 3, Kg: 140 }]
		})
	).not.toHaveProperty('isError', true);
	await rpc(context.request, token, 'describe_base', { base: 'Tables' });

	await page.goto(tablePath(table));
	await openAsk(page);
	await panel(page).getByTestId('thread-title').click();
	await panel(page).getByRole('list', { name: 'Threads' }).getByText('Claude Code').click();
	await expect(panel(page).getByTestId('thread-title')).toHaveText('Claude Code');
	await expect(cards(page)).toHaveCount(1);
	await expect(cards(page)).toContainText('Add 1 row to Lifts');
	await expect(cards(page)).toContainText('Deadlift');
	await expect(composer(page)).toHaveCount(0);

	await cards(page).getByRole('button', { name: 'Undo' }).click();
	await expect(cards(page)).toHaveAttribute('data-status', 'undone');
	await seeTable(page);
	await expect(page.getByText('2 rows')).toBeVisible();
	await expect(cell(page, 'Deadlift')).toHaveCount(0);

	await openAsk(page);
	await cards(page).getByRole('button', { name: 'Redo' }).click();
	await expect(cards(page)).toHaveAttribute('data-status', 'applied');
	await seeTable(page);
	await expect(cell(page, 'Deadlift')).toBeVisible();

	expect(
		(
			await context.request.post(
				`/api/ai/threads/${await toolThreadId(context.request)}/messages`,
				{
					data: { prompt: 'hello' }
				}
			)
		).status()
	).toBe(409);
});

async function toolThreadId(request: APIRequestContext): Promise<string> {
	const listed = (await (await request.get('/api/ai/threads')).json()) as {
		id: string;
		kind: string;
	}[];
	return listed.find((thread) => thread.kind === 'tool')?.id ?? '';
}

for (const [locale, reading, working] of [
	['en-US', 'Reading the data…', 'Ask'],
	['fr-FR', 'Lecture des données…', 'Demander']
] as const) {
	test.describe(locale, () => {
		test.use({ locale });

		test(`the step line names the tool at work (${locale})`, async ({ page, context, account }) => {
			void account;
			const { table } = await seedLifts(context.request);
			const key = await script(context.request, [
				{
					blocks: [
						{
							type: 'tool',
							id: 'toolu_read',
							name: 'query',
							input: { base: 'Tables', sql: 'select count(*) from "Lifts"' }
						}
					],
					holdAt: 'toolu_read'
				},
				{ blocks: [{ type: 'text', text: '2' }] }
			]);
			await page.goto(tablePath(table));
			const asker = page.locator('#ask-input');
			if (!(await asker.isVisible())) {
				await tapAsk(page, working);
			}
			await asker.fill(`${key} how many lifts`);
			await asker.press('Enter');

			await expect(page.getByTestId('step')).toHaveText(reading);
			await context.request.post(`${FAKE}/__release?key=${key}`);
			await expect(page.getByTestId('step')).toHaveCount(0);
			await expect(thread(page).getByText('2', { exact: true })).toBeVisible();
			const { requests } = await seen(context.request, key);
			expect(JSON.stringify(requests[0].messages.at(-1))).toContain(
				`Their screen (${locale}) writes today as`
			);
		});
	});
}

test('a reply that failed or was stopped runs again from where it was', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{ blocks: [{ type: 'text', text: 'Starting to answer' }], failAfter: 'Starting to answer' },
		{ blocks: [{ type: 'text', text: 'Back again.' }] },
		{
			blocks: [{ type: 'text', text: 'Counting every set you ever did' }],
			holdAfter: 'Counting every set you ever did'
		},
		{ blocks: [{ type: 'text', text: 'Shorter now.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} go`);

	await expect(thread(page).getByRole('alert')).toHaveText(
		'The assistant stopped responding. Try again.'
	);
	await thread(page).getByRole('button', { name: 'Retry' }).click();
	await expect(thread(page).getByText('Back again.')).toBeVisible();
	await expect(thread(page).getByRole('alert')).toHaveCount(0);

	let { requests } = await seen(context.request, key);
	expect(requests[1].messages).toEqual(requests[0].messages);

	await ask(page, `${key} count`);
	await expect.poll(async () => (await seen(context.request, key)).requests.length).toBe(3);
	await panel(page).getByRole('button', { name: 'Stop' }).click();
	await expect(thread(page).getByText('Stopped.')).toBeVisible();
	await thread(page).getByRole('button', { name: 'Retry' }).click();
	await expect(thread(page).getByText('Shorter now.')).toBeVisible();
	await expect(thread(page).getByText('Counting every set', { exact: false })).toHaveCount(0);

	({ requests } = await seen(context.request, key));
	expect(requests[3].messages).toEqual(requests[2].messages);
	expect(JSON.stringify(requests[3].messages)).not.toContain('Counting every set');
});

test('editing the last message takes back what its turn did and asks again', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_dead',
					name: 'add_rows',
					input: { base: 'Tables', table: 'Lifts', rows: [{ Exercise: 'Deadlift', Kg: 140 }] }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Logged the deadlift.' }] },
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_row',
					name: 'add_rows',
					input: { base: 'Tables', table: 'Lifts', rows: [{ Exercise: 'Row', Kg: 60 }] }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Logged the row.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} log a deadlift`);
	await expect(thread(page).getByText('Logged the deadlift.')).toBeVisible();

	await act(
		page,
		thread(page).getByText('log a deadlift'),
		thread(page).getByRole('button', { name: 'Edit' }),
		'Edit'
	);
	await expect(composer(page)).toHaveValue(`${key} log a deadlift`);
	await expect(composer(page)).toBeFocused();
	await composer(page).fill(`${key} log a row instead`);
	await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
	await expect(thread(page).getByText('Logged the row.')).toBeVisible();
	await expect(thread(page).getByText('log a deadlift')).toHaveCount(0);
	await expect(thread(page).getByText('Logged the deadlift.')).toHaveCount(0);

	await seeTable(page);
	await expect(cell(page, 'Row')).toBeVisible();
	await expect(cell(page, 'Deadlift')).toHaveCount(0);
	await expect(page.getByText('3 rows')).toBeVisible();

	const { requests } = await seen(context.request, key);
	const asked = JSON.stringify(requests[2].messages);
	expect(asked).toContain('log a row instead');
	expect(asked).not.toContain('log a deadlift');
	expect(asked).not.toContain('Add 1 row');
});

test('files attach to a message, reach the model, import whole, and stay with the thread', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const lines = [
		'date,kg',
		...Array.from({ length: 30_000 }, (_, at) => `2026-01-${(at % 28) + 1},${70 + (at % 20)}`)
	];
	const csv = Buffer.from(`${lines.join('\n')}\n`);
	const key = await script(context.request, [
		{
			blocks: [
				{ type: 'tool', id: 'toolu_import', name: 'import_file', input: { file: 'weigh-ins.csv' } }
			]
		},
		{ blocks: [{ type: 'text', text: 'Imported.' }] }
	]);
	await page.goto(tablePath(table));
	await openAsk(page);
	await panel(page)
		.locator('input[type=file]')
		.setInputFiles([
			{ name: 'weigh-ins.csv', mimeType: 'text/csv', buffer: csv },
			{
				name: 'scale.png',
				mimeType: 'image/png',
				buffer: Buffer.from(
					'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
					'base64'
				)
			}
		]);
	const attached = panel(page).getByRole('list', { name: 'Attached files' });
	await expect(attached.getByRole('listitem')).toHaveCount(2);
	await expect(attached).toContainText('weigh-ins.csv');
	await expect(panel(page).getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
	await composer(page).fill(`${key} import my weigh-ins`);
	await expect(panel(page).getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
	await panel(page).getByRole('button', { name: 'Send', exact: true }).click();

	await expect(thread(page).getByText('Imported.')).toBeVisible();
	await expect(cards(page).first()).toContainText('New table "weigh-ins" from weigh-ins.csv');
	await expect(thread(page).getByText('weigh-ins.csv', { exact: true })).toBeVisible();

	const { requests } = await seen(context.request, key);
	const told = JSON.stringify(requests[0].messages.at(-1));
	expect(told).toContain('30000 rows; the first 100 shown');
	expect(told).toContain('"type":"image"');
	expect(told).toContain('date,kg\\n2026-01-1,70');

	await seeTable(page);
	await openTable(page, 'weigh-ins');
	await expect(page.getByText('30000 rows')).toBeVisible();

	await page.reload();
	await openAsk(page);
	await expect(thread(page).getByText('scale.png', { exact: true })).toBeVisible();
});

test('the composer grows with its lines; Enter sends and Shift+Enter breaks a line', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [{ blocks: [{ type: 'text', text: 'Two lines.' }] }]);
	await page.goto(tablePath(table));
	await openAsk(page);
	const field = composer(page);
	const one = (await field.boundingBox())?.height ?? 0;

	await field.fill(key);
	await field.press('Shift+Enter');
	await field.pressSequentially('second line');
	await field.press('Shift+Enter');
	await field.pressSequentially('third line');
	await expect(field).toHaveValue(`${key}\nsecond line\nthird line`);
	expect((await field.boundingBox())?.height ?? 0).toBeGreaterThan(one * 1.8);

	// A file dropped on the panel or pasted into the field attaches to the message, never the import sheet.
	await panel(page).evaluate((node) => {
		const files = new DataTransfer();
		files.items.add(new File(['kg\n80\n'], 'dropped.csv', { type: 'text/csv' }));
		node.dispatchEvent(
			new DragEvent('dragover', { dataTransfer: files, bubbles: true, cancelable: true })
		);
		node.dispatchEvent(
			new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true })
		);
	});
	await field.evaluate((node) => {
		const files = new DataTransfer();
		files.items.add(new File(['a note'], 'pasted.txt', { type: 'text/plain' }));
		node.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true })
		);
	});
	const attached = panel(page).getByRole('list', { name: 'Attached files' });
	await expect(attached.getByRole('listitem')).toHaveCount(2);
	await expect(attached).toContainText('dropped.csv');
	await expect(attached).toContainText('pasted.txt');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(field).toHaveValue(`${key}\nsecond line\nthird line`);
	await attached.getByRole('button', { name: 'Remove dropped.csv' }).click();
	await attached.getByRole('button', { name: 'Remove pasted.txt' }).click();
	await expect(attached).toHaveCount(0);

	await field.press('Enter');
	await expect(thread(page).getByText('Two lines.')).toBeVisible();
	await expect(field).toHaveValue('');
	expect((await field.boundingBox())?.height ?? 0).toBeLessThan(one * 1.2);
	expect(await lastTold(context.request, key)).toContain('second line\\nthird line');
});

test('a thread replays byte for byte after a reload, its words on the way to a tool unseen', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{ type: 'note', text: 'Reading first.' },
				{ type: 'text', text: 'Let me look.' },
				{
					type: 'tool',
					id: 'toolu_query',
					name: 'query',
					input: { base: 'Tables', sql: 'select count(*) from "Lifts"' }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Two rows in **Lifts**.' }] },
		{ blocks: [{ type: 'text', text: 'Still two.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} how many`);
	await expect(thread(page).locator('strong', { hasText: 'Lifts' })).toBeVisible();
	await expect(thread(page).getByText('Reading first.')).toHaveCount(0);
	await expect(thread(page).getByText('Let me look.')).toHaveCount(0);

	await page.reload();
	await openAsk(page);
	await expect(thread(page).getByText(`${key} how many`)).toBeVisible();
	await expect(thread(page).getByText('Two rows in')).toBeVisible();

	await ask(page, `${key} and now`);
	await expect(thread(page).getByText('Still two.')).toBeVisible();

	const { requests } = await seen(context.request, key);
	const [first, second, third] = requests;
	expect(second.messages.slice(0, first.messages.length)).toEqual(first.messages);
	expect(third.messages.slice(0, second.messages.length)).toEqual(second.messages);
	expect(JSON.stringify(third.messages)).toContain('signature');
	expect(third.body.system).toEqual(first.body.system);
	expect(third.body.tools).toEqual(first.body.tools);
	expect(first.body.output_config).toEqual({ effort: 'low' });
});

test('a declined message leaves the model’s history, and what the turn did stands', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	const key = await script(context.request, [
		{ blocks: [], stop: 'refusal' },
		{ blocks: [{ type: 'text', text: 'Back on track.' }] }
	]);
	await page.goto(tablePath(table));
	await ask(page, `${key} the message that gets declined`);
	await expect(thread(page).getByText('The assistant declined this request.')).toBeVisible();
	await expect(thread(page).getByRole('button', { name: 'Retry' })).toHaveCount(0);

	await ask(page, `${key} something else`);
	await expect(thread(page).getByText('Back on track.')).toBeVisible();
	const { requests } = await seen(context.request, key);
	expect(JSON.stringify(requests.at(-1)?.messages)).not.toContain('the message that gets declined');
});

test('with no key on the server there is no entry at all, and the app still works', async ({
	page,
	context,
	account
}) => {
	void account;
	const { table } = await seedLifts(context.request);
	await page.route('**/api/health', async (route) => {
		const response = await route.fetch();
		await route.fulfill({ response, json: { ...(await response.json()), assistant: false } });
	});
	await page.goto(tablePath(table));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
	await expect(cell(page, 'Bench')).toBeVisible();
	await expect(page.getByRole('button', { name: /^Ask/u })).toHaveCount(0);
	await expect(panel(page)).toHaveCount(0);
});

for (const [locale, ui] of [
	['en-US', { button: 'Ask', composer: 'Ask, log, fix', send: 'Send' }],
	['fr-FR', { button: 'Demander', composer: 'Demande, note, corrige', send: 'Envoyer' }]
] as const) {
	test.describe(`the chat in ${locale}`, () => {
		test.use({ locale });

		test('a reply keeps its line breaks, and Escape on a message’s menu leaves the panel open', async ({
			page,
			context,
			account
		}) => {
			void account;
			const { table } = await seedLifts(context.request);
			const key = await script(context.request, [
				{ blocks: [{ type: 'text', text: 'Bench: **80 kg,\neight** reps.\nSquat: 100 kg.' }] }
			]);
			await page.goto(tablePath(table));
			await tapAsk(page, ui.button);
			const chat = page.locator(`aside[aria-label="${ui.button}"]`);
			await chat.getByPlaceholder(ui.composer).fill(`${key} what did I lift`);
			await chat.getByRole('button', { name: ui.send, exact: true }).click();
			const reply = thread(page).locator('p', { hasText: 'Squat' });
			await expect(reply).toBeVisible();
			await page.screenshot({ path: test.info().outputPath('reply.png') });
			// toHaveText folds line breaks into spaces: the rendered text is read as it is.
			expect(await reply.innerText()).toBe('Bench: 80 kg,\neight reps.\nSquat: 100 kg.');
			await expect(reply.locator('strong')).toHaveCount(1);

			const asked = thread(page).getByText('what did I lift');
			if (isPhone()) await asked.dispatchEvent('contextmenu');
			else await asked.click({ button: 'right' });
			const menu = page.getByRole('menu');
			await expect(menu).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(menu).toHaveCount(0);
			await expect(chat).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(chat).toBeHidden();
		});
	});
}
