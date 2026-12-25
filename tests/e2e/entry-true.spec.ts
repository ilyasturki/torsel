import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	type FieldSpec,
	reorder
} from '../../src/lib/core/actions.ts';
import { DELETED, type Rec, type Value, type ViewConfig } from '../../src/lib/core/model.ts';
import type { Workspace } from '../../src/lib/core/workspace.ts';
import names from '../../src/lib/i18n/names.ts';
import {
	expect,
	mint,
	pick,
	rpc,
	seed,
	syncFromSource,
	tablePath,
	test,
	toastButton,
	viewSettings
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());
const choices = (list: string[]) => list.map((name) => ({ name, color: null }));

const form = (page: Page): Locator => page.getByRole('group', { name: 'New row' });
const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name });
const button = (page: Page, name: string | RegExp): Locator =>
	page.getByRole('button', { name, exact: typeof name === 'string' });
const add = (page: Page): Locator => button(page, 'Add');
const option = (page: Page, name: RegExp): Locator => form(page).getByRole('button', { name });
const progress = (page: Page, of: string): Locator => page.getByRole('img', { name: of });
const today = (): string => new Date().toISOString().slice(0, 10);

type Seeded = { path: string; table: string; ids: string[] };

function filled(
	ws: Workspace,
	commit: (changes: ReturnType<typeof createBase>['changes']) => void,
	base: string,
	name: string,
	fields: FieldSpec[],
	rows: Value[][]
) {
	const made = createTable(ws, base, name, fields, () => defaultViews(names.en));
	commit(made.changes);
	const { changes, ids } = insertRows(
		ws,
		made.id,
		rows.map((row) => Object.fromEntries(row.map((value, at) => [made.fieldIds[at], value])))
	);
	commit(changes);
	return { id: made.id, fieldIds: made.fieldIds, rows: ids };
}

/** One table and its form, for tables that have nothing to do with sets. */
function seedTable(
	request: APIRequestContext,
	name: string,
	fields: FieldSpec[],
	rows: Value[][],
	config: (ids: string[]) => ViewConfig = () => ({})
): Promise<Seeded> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Life');
		commit(base.changes);
		const made = filled(ws, commit, base.id, name, fields, rows);
		const entry = createView(ws, made.id, {
			name: 'Add one',
			type: 'entry',
			config: config(made.fieldIds)
		});
		commit(entry.changes);
		return { path: tablePath(made.id, entry.id), table: made.id, ids: made.fieldIds };
	});
}

/** Articles by shop and what was bought, the article a plain text there. */
function seedBuys(request: APIRequestContext): Promise<Seeded> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const shops = choices(['Market', 'Bakery']);
		const items = filled(
			ws,
			commit,
			base.id,
			'Items',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Shop', type: 'choice', choices: shops },
				{ name: 'Price', type: 'number' }
			],
			[
				['Milk', 'Market', 2],
				['Bread', 'Bakery', 3]
			]
		);
		const buys = filled(
			ws,
			commit,
			base.id,
			'Buys',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Date', type: 'date' },
				{ name: 'Shop', type: 'choice', choices: shops },
				{ name: 'Price', type: 'number' }
			],
			[]
		);
		const [item, , shop, price] = buys.fieldIds;
		const entry = createView(ws, buys.id, {
			name: 'Shopping',
			type: 'entry',
			config: {
				source: {
					field: item,
					table: items.id,
					name: items.fieldIds[0],
					where: { field: items.fieldIds[1], equals: shop },
					starts: [{ field: price, from: items.fieldIds[2] }]
				}
			}
		});
		commit(entry.changes);
		return { path: tablePath(buys.id, entry.id), table: buys.id, ids: buys.fieldIds };
	});
}

/** A log of sets by day, its lifts out of a planned table; `lifts` are those already choices. */
function seedSets(
	request: APIRequestContext,
	lifts: string[] = ['Row', 'Curl'],
	more: string[] = [],
	planned = 2,
	extra: Value[][] = [],
	planListed = false
): Promise<Seeded & { view: string }> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const days = choices(['Pull', 'Push']);
		const plan = filled(
			ws,
			commit,
			base.id,
			'Plan',
			[
				{ name: 'Lift', type: 'text' },
				{ name: 'Day', type: 'choice', choices: days },
				{ name: 'Sets', type: 'number' },
				{ name: 'Reps', type: 'text' }
			],
			[
				['Row', 'Pull', 2, '6-10'],
				['Curl', 'Pull', 2, '10-15'],
				['Press', 'Push', 2, '5-8'],
				...more.map((lift) => [lift, 'Pull', planned, '8-12'])
			]
		);
		if (planListed) {
			const others = ws.views(plan.id).map((view) => view.id);
			const list = createView(ws, plan.id, { name: 'Listed', type: 'list', config: {} });
			commit(list.changes);
			commit(reorder(ws, [list.id, ...others]));
		}
		const log = filled(
			ws,
			commit,
			base.id,
			'Log',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Lift', type: 'choice', choices: choices(lifts) },
				{ name: 'Day', type: 'choice', choices: days },
				{ name: 'Set', type: 'number' },
				{ name: 'Kg', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			[
				...['2026-01-04', '2026-01-05'].flatMap((day) =>
					lifts.flatMap((lift, at) =>
						[1, 2].map((set) => [day, lift, 'Pull', set, 40 - at * 30, 10 + at * 2])
					)
				),
				...extra
			]
		);
		const [, lift, day, , kg, reps] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Session',
			type: 'entry',
			config: {
				fields: [lift, day, log.fieldIds[3], kg, reps],
				source: {
					field: lift,
					table: plan.id,
					name: plan.fieldIds[0],
					where: { field: plan.fieldIds[1], equals: day },
					count: plan.fieldIds[2],
					starts: [{ field: reps, from: plan.fieldIds[3] }]
				}
			}
		});
		commit(entry.changes);
		return {
			path: tablePath(log.id, entry.id),
			table: log.id,
			ids: log.fieldIds,
			view: entry.id
		};
	});
}

/** Chores by room, logged in a table whose own room lists nothing yet. */
function seedChores(
	request: APIRequestContext,
	type: 'text' | 'choice',
	placed: boolean
): Promise<Seeded> {
	const room: FieldSpec =
		type === 'text' ? { name: 'Room', type } : { name: 'Room', type, choices: [] };
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const chores = filled(
			ws,
			commit,
			base.id,
			'Chores',
			[
				{ name: 'Chore', type: 'text' },
				{ name: 'Room', type: 'text' }
			],
			[
				['Mow', placed ? 'Garden' : null],
				['Dust', placed ? 'Study' : null]
			]
		);
		const log = filled(
			ws,
			commit,
			base.id,
			'Done',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Chore', type: 'text' },
				room,
				{ name: 'Minutes', type: 'number' }
			],
			[]
		);
		const [, chore, where] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Log',
			type: 'entry',
			config: {
				source: {
					field: chore,
					table: chores.id,
					name: chores.fieldIds[0],
					where: { field: chores.fieldIds[1], equals: where }
				}
			}
		});
		commit(entry.changes);
		return { path: tablePath(log.id, entry.id), table: log.id, ids: log.fieldIds };
	});
}

async function records(context: BrowserContext): Promise<Rec[]> {
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	return ((await response.json()) as { records: Rec[] }).records;
}

/** Today's rows as the server holds them. */
async function stored(context: BrowserContext, table: string): Promise<Rec['data'][]> {
	return (await records(context))
		.filter((rec) => rec.kind === 'row' && rec.parent === table && !rec.data[DELETED])
		.map((rec) => rec.data)
		.filter((data) => Object.values(data).includes(today()));
}

async function choicesOf(context: BrowserContext, field: string): Promise<string[]> {
	const rec = (await records(context)).find((other) => other.id === field);
	return ((rec?.data.choices ?? []) as unknown as { name: string }[]).map((choice) => choice.name);
}

/** Past the time in which a second tap counts as the double of the first. */
const pause = (page: Page): Promise<void> => page.clock.fastForward(600);

/** The pull day open, its first lift ready to log. */
async function startPull(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await press(button(page, /^Pull/u));
	await expect(box(page, 'Kg')).toHaveValue('40');
}

test.beforeEach(async ({ page, account }) => {
	void account;
	await page.clock.install();
});

const JOURNAL: FieldSpec[] = [
	{ name: 'Date', type: 'date' },
	{ name: 'Mood', type: 'number' },
	{ name: 'Sleep', type: 'number' },
	{ name: 'Sport', type: 'check' }
];
const JOURNAL_ROWS = [
	['2026-01-04', 6, 7, true],
	['2026-01-05', 5, 8, false]
];

test('a journal opens empty, yesterday only a hint that − and + start from', async ({
	page,
	context
}) => {
	const seeded = await seedTable(context.request, 'Journal', JOURNAL, JOURNAL_ROWS);
	await page.goto(seeded.path);
	await expect(box(page, 'Mood')).toHaveAttribute('placeholder', '5');
	await expect(box(page, 'Mood')).toHaveValue('');
	await expect(box(page, 'Sleep')).toHaveValue('');
	await expect(add(page)).toBeDisabled();

	await press(button(page, 'Sleep minus'));
	await expect(box(page, 'Sleep')).toHaveValue('7');
	await press(add(page));
	await expect
		.poll(async () => (await stored(context, seeded.table)).map((row) => Object.values(row)))
		.toEqual([expect.not.arrayContaining([5])]);
});

test('the count of all rows follows a row added under it', async ({ page, context }) => {
	test.skip(!onPhone(), 'a wide screen shows the rows themselves');
	const seeded = await seedTable(context.request, 'Journal', JOURNAL, JOURNAL_ROWS);
	await page.goto(seeded.path);
	const all = page.getByRole('link', { name: 'All rows' });
	await expect(all).toContainText(String(JOURNAL_ROWS.length));
	await press(button(page, 'Sleep minus'));
	await press(add(page));
	await expect(all).toContainText(String(JOURNAL_ROWS.length + 1));
});

const LONE: {
	name: string;
	fields: FieldSpec[];
	rows: Value[][];
	key?: string;
	empty: string[];
}[] = [
	{
		name: 'Weight',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Weight', type: 'number', unit: 'kg' }
		],
		rows: [
			['2026-01-04', 72],
			['2026-01-05', 71.5]
		],
		empty: ['Weight']
	},
	{
		name: 'Expenses',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Kind', type: 'choice', choices: choices(['Food', 'Travel']) },
			{ name: 'Amount', type: 'currency' }
		],
		rows: [
			['2026-01-04', 'Food', 12],
			['2026-01-04', 'Food', 30],
			['2026-01-05', 'Food', 48.5],
			['2026-01-06', 'Travel', 9],
			['2026-01-07', 'Food', 20]
		],
		key: 'Food',
		empty: ['Amount']
	},
	{
		name: 'Stock',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Product', type: 'choice', choices: choices(['Flour', 'Sugar']) },
			{ name: 'Left', type: 'number' }
		],
		rows: [
			['2026-01-04', 'Flour', 12],
			['2026-01-04', 'Sugar', 4],
			['2026-01-05', 'Flour', 10],
			['2026-01-05', 'Sugar', 3]
		],
		key: 'Flour',
		empty: ['Left']
	},
	{
		name: 'Habit',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Habit', type: 'choice', choices: choices(['Read', 'Walk']) },
			{ name: 'Time', type: 'duration' }
		],
		rows: [
			['2026-01-04', 'Read', 1800],
			['2026-01-05', 'Read', 2400],
			['2026-01-05', 'Walk', 3600]
		],
		key: 'Read',
		empty: ['Time']
	}
];

for (const { name, fields, rows, key, empty } of LONE) {
	test(`${name}: no number is filled before it is said`, async ({ page, context }) => {
		const seeded = await seedTable(context.request, name, fields, rows);
		await page.goto(seeded.path);
		if (key !== undefined) await press(form(page).getByRole('button', { name: key, exact: true }));
		for (const field of empty) {
			await expect(box(page, field)).toHaveAttribute('placeholder', /\d/u);
			await expect(box(page, field)).toHaveValue('');
		}
	});
}

test('rows given several times a day for one thing keep their numbers filled', async ({
	page,
	context
}) => {
	const seeded = await seedTable(
		context.request,
		'Deliveries',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Depot', type: 'choice', choices: choices(['North', 'South']) },
			{ name: 'Crates', type: 'number' }
		],
		[
			['2026-01-04', 'North', 12],
			['2026-01-04', 'North', 12],
			['2026-01-05', 'North', 14],
			['2026-01-05', 'North', 14]
		]
	);
	await page.goto(seeded.path);
	await press(form(page).getByRole('button', { name: 'North', exact: true }));
	await expect(box(page, 'Crates')).toHaveValue('14');
});

test('keeping the numbers filled is a line of Display, and a setting of the connected tool', async ({
	page,
	context
}) => {
	const seeded = await seedTable(context.request, 'Journal', JOURNAL, JOURNAL_ROWS);
	await page.goto(seeded.path);
	await expect(box(page, 'Mood')).toHaveValue('');
	await viewSettings(page);
	const keep = page.getByRole('dialog').getByRole('checkbox', { name: 'Keep the numbers filled' });
	await expect(keep).not.toBeChecked();
	await press(keep);
	await expect(keep).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(box(page, 'Mood')).toHaveValue('5');

	await expect
		.poll(async () =>
			(await records(context)).some((rec) => (rec.data.config as ViewConfig | undefined)?.keep)
		)
		.toBe(true);

	const token = await mint(context.request);
	const set = (value: unknown) =>
		rpc(context.request, token, 'update_view', {
			base: 'Life',
			table: 'Journal',
			view: 'Add one',
			config: { keep: value }
		});
	expect((await set('often')).isError).toBe(true);
	const cleared = await set(null);
	expect(cleared.isError, cleared.content[0].text).toBeFalsy();
	await page.reload();
	await expect(box(page, 'Mood')).toHaveAttribute('placeholder', '5');
	await expect(box(page, 'Mood')).toHaveValue('');
});

test('a source over a text field shows it once, and a new name is logged whole', async ({
	page,
	context
}) => {
	const seeded = await seedBuys(context.request);
	await page.goto(seeded.path);
	await press(button(page, 'Market'));
	await expect(box(page, 'Price')).toHaveValue('2');
	await expect(form(page).getByRole('textbox')).toHaveCount(1);

	await press(button(page, 'Another item'));
	const search = page.getByRole('dialog').getByRole('textbox', { name: 'Item' });
	await search.pressSequentially('Kiwi');
	await press(page.getByRole('dialog').getByRole('button', { name: 'Kiwi', exact: true }));
	await expect(option(page, /^Kiwi/u)).toHaveAttribute('aria-expanded', 'true');
	await box(page, 'Price').fill('6');
	await press(add(page));
	await expect
		.poll(async () => (await stored(context, seeded.table)).map((row) => row[seeded.ids[0]]))
		.toEqual(['Kiwi']);
	await expect(option(page, /^K\b/u)).toHaveCount(0);
});

test('two rows of one name in the table the day’s field links to open the form', async ({
	page,
	context
}) => {
	const seeded = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Work');
		commit(base.changes);
		const sites = filled(
			ws,
			commit,
			base.id,
			'Sites',
			[{ name: 'Site', type: 'text' }],
			[['Garden'], ['Garden'], ['Kitchen']]
		);
		const tasks = filled(
			ws,
			commit,
			base.id,
			'Tasks',
			[
				{ name: 'Task', type: 'text' },
				{ name: 'Site', type: 'link', target: sites.id }
			],
			[
				['Weed', sites.rows[0]],
				['Mow', sites.rows[1]],
				['Paint', sites.rows[2]]
			]
		);
		const log = filled(
			ws,
			commit,
			base.id,
			'Time',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Task', type: 'choice', choices: [] },
				{ name: 'Site', type: 'link', target: sites.id },
				{ name: 'Hours', type: 'number' }
			],
			[]
		);
		const [, task, site] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Track',
			type: 'entry',
			config: {
				source: {
					field: task,
					table: tasks.id,
					name: tasks.fieldIds[0],
					where: { field: tasks.fieldIds[1], equals: site }
				}
			}
		});
		commit(entry.changes);
		return tablePath(log.id, entry.id);
	});
	await page.goto(seeded);
	await press(button(page, 'Garden'));
	await expect(option(page, /^Weed/u)).toBeVisible();
	await expect(option(page, /^Mow/u)).toBeVisible();
	await press(button(page, /^Garden/u));
	await expect(page.getByRole('dialog').getByRole('button', { name: 'Garden' })).toHaveCount(1);
});

test('two views of one name are both in the table’s menu', async ({ page, context }) => {
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Life');
		commit(base.changes);
		const made = filled(ws, commit, base.id, 'Notes', [{ name: 'Name', type: 'text' }], [['One']]);
		for (let at = 0; at < 2; at++) {
			commit(createView(ws, made.id, { name: 'Mine', type: 'grid', config: {} }).changes);
		}
		return tablePath(made.id);
	});
	await page.goto(path);
	await press(button(page, 'More'));
	await expect(page.getByText('Mine', { exact: true })).toHaveCount(1);
	await expect(page.getByText('Mine 2', { exact: true })).toHaveCount(1);
});

test('a logged set whose weight is cleared stays, open to be filled again', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await expect(box(page, 'Kg')).toHaveValue('40');
	await press(add(page));
	const first = button(page, /^1\b.*40/u);
	await press(first);
	await box(page, 'Kg').fill('');
	await press(button(page, 'Done'));

	const row = form(page).getByRole('button', { name: /^1\b.*10/u });
	await expect(row).toBeVisible();
	await expect(progress(page, '1 of 2')).toBeVisible();
	await page.reload();
	await expect(row).toBeVisible();
	await press(row);
	await box(page, 'Kg').fill('42');
	await press(button(page, 'Done'));
	await expect
		.poll(async () => (await stored(context, seeded.table)).map((data) => data[seeded.ids[4]]))
		.toEqual([42]);
});

test('opening a planned lift adds nothing: its first set does', async ({ page, context }) => {
	const seeded = await seedSets(context.request, ['Row']);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await press(option(page, /^Curl/u));
	await expect(option(page, /^Curl/u)).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('status')).toHaveCount(0);
	expect(await choicesOf(context, seeded.ids[1])).toEqual(['Row']);

	await box(page, 'Kg').fill('10');
	await press(add(page));
	await expect.poll(() => choicesOf(context, seeded.ids[1])).toEqual(['Row', 'Curl']);
	await press(toastButton(page, 'Undo'));
	await expect.poll(() => choicesOf(context, seeded.ids[1])).toEqual(['Row']);
});

test('the toast covers nothing one taps next', async ({ page, context }) => {
	const more = ['Shrug', 'Pulldown', 'Face pull', 'Pullover'];
	const seeded = await seedSets(context.request, ['Row', 'Curl'], more);
	await startPull(page, seeded.path);
	for (const lift of ['Row', ...more]) {
		if (lift !== 'Row') {
			await press(option(page, new RegExp(`^${lift}`, 'u')));
			await box(page, 'Kg').fill('20');
			await box(page, 'Reps').fill('8');
		}
		await press(add(page));
		await expect(progress(page, '1 of 2')).not.toHaveCount(0);
		const toast = page.getByRole('status').filter({ hasText: 'Row added' });
		await expect(toast).toBeVisible();
		const over = (await toast.boundingBox())!;
		for (const target of [
			box(page, 'Kg'),
			box(page, 'Reps'),
			button(page, 'Another lift'),
			add(page)
		]) {
			const under = (await target.boundingBox())!;
			const apart =
				under.y >= over.y + over.height ||
				under.y + under.height <= over.y ||
				under.x >= over.x + over.width ||
				under.x + under.width <= over.x;
			expect(apart, `${lift}: ${target}`).toBe(true);
		}
		await pause(page);
	}
});

test('a double tap on the last set, then on the next lift, does one thing each', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await expect(box(page, 'Kg')).toHaveValue('40');
	const main = (await add(page).boundingBox())!;
	const twice = async (on = main): Promise<void> => {
		const [x, y] = [on.x + on.width / 2, on.y + on.height / 2];
		for (let at = 0; at < 2; at++) {
			await (onPhone() ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
		}
	};
	await pause(page);
	await twice();
	await expect(progress(page, '2 of 2')).toBeVisible();
	await expect(option(page, /^Row/u)).toHaveAttribute('aria-expanded', 'true');

	await pause(page);
	const onward = button(page, 'Curl').last();
	await expect(onward).toBeEnabled();
	await twice((await onward.boundingBox())!);
	await expect(option(page, /^Curl/u)).toHaveAttribute('aria-expanded', 'true');
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(2);
});

test('Enter adds and leaves the caret in the first field, row after row', async ({
	page,
	context
}) => {
	test.skip(onPhone(), 'a phone keeps its keyboard down between rows');
	const seeded = await seedSets(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await box(page, 'Kg').click();
	for (const [kg, reps] of [
		['41', '9'],
		['42', '8']
	]) {
		await page.keyboard.type(kg);
		await page.keyboard.press('Enter');
		await page.keyboard.type(reps);
		await page.keyboard.press('Enter');
		await expect(button(page, new RegExp(`${kg} × ${reps}`, 'u'))).toBeVisible();
		await expect(box(page, 'Kg')).toBeFocused();
		await pause(page);
	}
	await expect
		.poll(async () =>
			(await stored(context, seeded.table)).map((row) => row[seeded.ids[4]]).toSorted()
		)
		.toEqual([41, 42]);
});

test('« One more » adds a row, even from a correction', async ({ page, context }) => {
	const seeded = await seedSets(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await pause(page);
	await press(add(page));
	await expect(progress(page, '2 of 2')).toBeVisible();
	await press(button(page, /^1\b.*40/u));
	await expect(button(page, 'Done')).toBeVisible();
	await pause(page);
	await press(button(page, 'One more'));
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(3);
});

test('a field typed then emptied leaves nothing waiting', async ({ page, context }) => {
	const seeded = await seedTable(context.request, 'Journal', JOURNAL, JOURNAL_ROWS);
	await page.goto(seeded.path);
	const drafts = () =>
		page.evaluate(() =>
			Object.keys(localStorage).filter((key) => key.startsWith('torsel.draft.entry.'))
		);
	await box(page, 'Mood').fill('7');
	await expect.poll(drafts).toHaveLength(1);
	await box(page, 'Mood').fill('');
	await expect.poll(drafts).toEqual([]);
	await expect(box(page, 'Mood')).toHaveAttribute('placeholder', '5');
});

test('the table proposed for the choices is the one that holds them', async ({ page, context }) => {
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		filled(ws, commit, base.id, 'Films', [{ name: 'Title', type: 'text' }], [['Alien'], ['Ran']]);
		const shops = choices(['Market', 'Bakery']);
		filled(
			ws,
			commit,
			base.id,
			'Catalogue',
			[
				{ name: 'Ref', type: 'text' },
				{ name: 'Label', type: 'text' },
				{ name: 'Shop', type: 'choice', choices: shops }
			],
			[
				['a1', 'Milk', 'Market'],
				['a2', 'Eggs', 'Market']
			]
		);
		const buys = filled(
			ws,
			commit,
			base.id,
			'Buys',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Item', type: 'choice', choices: choices(['Milk', 'Eggs']) },
				{ name: 'Shop', type: 'choice', choices: shops }
			],
			[['2026-01-05', 'Milk', 'Market']]
		);
		const entry = createView(ws, buys.id, { name: 'Shopping', type: 'entry', config: {} });
		commit(entry.changes);
		return tablePath(buys.id, entry.id);
	});
	await page.goto(path);
	await viewSettings(page);
	const settings = page.getByRole('dialog');
	await pick(settings.getByRole('combobox', { name: 'Choices from another table' }), 'Item');
	for (const [name, value] of [
		['Table', 'Catalogue'],
		['Named by', 'Label'],
		['Only the rows of Catalogue whose', 'Shop'],
		['Is, in this form, the', 'Shop']
	]) {
		await expect(settings.getByRole('combobox', { name, exact: true })).toHaveValue(value);
	}
});

test('another day chosen while correcting a set leaves the set on its own', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	await press(button(page, /^1\b.*40/u));
	await expect(button(page, 'Done')).toBeVisible();
	await press(button(page, /^Pull/u));
	await press(page.getByRole('dialog').getByRole('button', { name: 'Yesterday', exact: true }));
	await expect(button(page, 'Done')).toHaveCount(0);
	await box(page, 'Kg').fill('55');
	await press(add(page));
	await expect
		.poll(
			async () => (await records(context)).filter((rec) => rec.data[seeded.ids[4]] === 55).length
		)
		.toBe(1);
	expect((await stored(context, seeded.table)).map((row) => row[seeded.ids[4]])).toEqual([40]);
});

test('a double tap on Add logs one row, even one with a note', async ({ page, context }) => {
	const seeded = await seedTable(
		context.request,
		'Weight',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Weight', type: 'number' },
			{ name: 'Note', type: 'longtext' }
		],
		[['2026-01-04', 72, 'tired']],
		() => ({ keep: true })
	);
	await page.goto(seeded.path);
	await expect(box(page, 'Weight')).toHaveValue('72');
	await press(button(page, 'Note'));
	await box(page, 'Note').fill('rested');
	const at = (await add(page).boundingBox())!;
	const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
	for (let tap = 0; tap < 2; tap++) {
		await (onPhone() ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
	}
	await expect(box(page, 'Note')).toHaveCount(0);
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
	await page.reload();
	await expect(page.getByText('2 rows')).toBeVisible();
});

/** A log whose last session is the plan for the next, with no table of lifts. */
function seedPlan(request: APIRequestContext): Promise<Seeded> {
	return seedTable(
		request,
		'Rounds',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Tour', type: 'choice', choices: choices(['North']) },
			{ name: 'Stop', type: 'choice', choices: choices(['Farm', 'Mill']) },
			{ name: 'Crates', type: 'number' },
			{ name: 'Comment', type: 'longtext' }
		],
		['2026-01-04', '2026-01-05'].flatMap((day, at) => [
			[day, 'North', 'Farm', 10 + at],
			[day, 'North', 'Farm', 20 + at],
			[day, 'North', 'Mill', 30 + at]
		]),
		([, tour, stop]) => ({ match: [tour, stop] })
	);
}

test('a planned row being corrected is the one named and lit, without last time', async ({
	page,
	context
}) => {
	const seeded = await seedPlan(context.request);
	await page.goto(seeded.path);
	await expect(box(page, 'Crates')).toHaveValue('11');
	for (const next of ['21', '31']) {
		await press(add(page));
		await expect(box(page, 'Crates')).toHaveValue(next);
		await pause(page);
	}
	await expect(form(page).getByRole('heading', { name: 'Mill' })).toBeVisible();
	const past = page.getByRole('group', { name: 'Last time' });
	await press(past.getByRole('button').filter({ hasText: '11' }).first());
	await expect(button(page, 'Done')).toBeVisible();
	await expect(box(page, 'Crates')).toHaveValue('11');
	await expect(form(page).getByRole('heading', { name: 'Farm' })).toBeVisible();
	await expect(form(page).getByRole('heading', { name: 'Mill' })).toHaveCount(0);
	await expect(form(page).getByText('Last time')).toHaveCount(0);
});

test('a correction left open overnight is finished, and the new day adds a row', async ({
	page,
	context
}) => {
	const now = new Date();
	await page.clock.setSystemTime(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59)
	);
	const seeded = await seedTable(context.request, 'Journal', JOURNAL, JOURNAL_ROWS);
	await page.goto(seeded.path);
	await box(page, 'Mood').fill('9');
	await press(add(page));
	await expect(box(page, 'Mood')).toHaveValue('');
	await press(
		page.getByRole('group', { name: 'Last time' }).getByRole('listitem').first().getByRole('button')
	);
	await expect(button(page, 'Done')).toBeVisible();
	await page.clock.fastForward('02:00');
	await expect(button(page, 'Done')).toHaveCount(0);
	await expect(box(page, 'Mood')).toHaveValue('');
});

test('a suggestion picked while correcting goes into that row', async ({ page, context }) => {
	const seeded = await seedTable(
		context.request,
		'Films',
		[
			{ name: 'Title', type: 'text' },
			{ name: 'Date', type: 'date' },
			{ name: 'Maker', type: 'text' }
		],
		[
			['Alien', '2026-01-04', 'Scott'],
			['Alien', '2026-01-05', 'Scott'],
			['Ran', '2026-01-06', 'Kurosawa']
		]
	);
	await page.goto(seeded.path);
	const title = page.getByRole('combobox', { name: 'Title' });
	const past = page.getByRole('group', { name: 'Last time' });
	await press(past.getByRole('listitem').filter({ hasText: 'Ran' }).getByRole('button'));
	await expect(title).toHaveValue('Ran');
	await title.fill('Ali');
	await press(page.getByRole('option', { name: /Alien/u }));
	await expect(title).toHaveValue('Alien');
	await press(button(page, 'Done'));
	await expect(title).toHaveValue('');
	await expect(add(page)).toBeDisabled();
	await expect
		.poll(async () =>
			(await records(context))
				.filter((rec) => rec.parent === seeded.table && rec.kind === 'row')
				.map((rec) => [rec.data[seeded.ids[0]], rec.data[seeded.ids[2]]])
		)
		.toEqual([
			['Alien', 'Scott'],
			['Alien', 'Scott'],
			['Alien', 'Scott']
		]);
});

test('a number emptied while correcting keeps the form on its lift, and a wrong one is named', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	await pause(page);
	await press(option(page, /^Curl/u));
	await box(page, 'Kg').fill('12');
	await press(add(page));
	await press(option(page, /^Row/u));
	await press(button(page, /^1\b.*40/u));
	await box(page, 'Kg').fill('');
	await expect(option(page, /^Row/u)).toHaveAttribute('aria-expanded', 'true');
	await box(page, 'Kg').fill('4x');
	await box(page, 'Reps').focus();
	await expect(page.getByRole('alert')).toContainText('"4x"');
});

test('an emptied number is written on leaving the row, never while it is retyped', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	const row = button(page, /^1\b.*40/u);
	await press(row);
	await box(page, 'Kg').fill('');
	await expect(row).toBeVisible();
	await page.reload();
	await expect(row).toBeVisible();
	const kg = async () =>
		(await stored(context, seeded.table)).map((data) => data[seeded.ids[4]] ?? null);
	await expect.poll(kg).toEqual([40]);

	await press(row);
	await box(page, 'Kg').fill('');
	await press(button(page, 'Done'));
	await expect.poll(kg).toEqual([null]);
});

test('leaving a row on a number nobody can read says so, and the old one stays', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	const row = button(page, /^1\b.*40/u);
	await press(row);
	await box(page, 'Kg').fill('4x');
	await press(button(page, 'Done'));
	await expect(page.getByRole('status').filter({ hasText: '"4x" isn\'t a number.' })).toBeVisible();
	await expect(row).toBeVisible();
});

test('a lift planned forty times keeps its name in sight', async ({ page, context }) => {
	const seeded = await seedSets(context.request, ['Row', 'Curl'], ['Farmer walk'], 40);
	await startPull(page, seeded.path);
	await expect(option(page, /^Farmer walk/u)).toContainText('0 / 40');
	const name = page.getByText('Farmer walk', { exact: true });
	expect((await name.boundingBox())!.width).toBeGreaterThan(60);
});

for (const type of ['text', 'choice'] as const) {
	test(`choices narrowed by a ${type} with nothing to pick yet offer what their table says`, async ({
		page,
		context
	}) => {
		const seeded = await seedChores(context.request, type, true);
		await page.goto(seeded.path);
		await press(button(page, 'Garden'));
		await expect(option(page, /^Mow/u)).toBeVisible();
		await expect(option(page, /^Dust/u)).toHaveCount(0);
		await press(option(page, /^Mow/u));
		await box(page, 'Minutes').fill('20');
		await press(add(page));
		await expect
			.poll(async () =>
				(await stored(context, seeded.table)).map((row) => [row[seeded.ids[2]], row[seeded.ids[1]]])
			)
			.toEqual([['Garden', 'Mow']]);
	});
}

test('choices narrowed by a field their table leaves empty are all offered', async ({
	page,
	context
}) => {
	const seeded = await seedChores(context.request, 'text', false);
	await page.goto(seeded.path);
	await expect(option(page, /^Mow/u)).toBeVisible();
	await expect(option(page, /^Dust/u)).toBeVisible();
});

const yesterday = (): string => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

/** The header's drawer, and yesterday in it. */
async function onYesterday(page: Page, session: RegExp): Promise<void> {
	await press(option(page, session).first());
	await press(page.getByRole('dialog').getByRole('button', { name: 'Yesterday', exact: true }));
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

for (const from of ['the form', 'a correction']) {
	test(`another day, picked from ${from}, opens on its own session`, async ({ page, context }) => {
		const seeded = await seedSets(context.request, ['Row', 'Curl'], [], 2, [
			[yesterday(), 'Press', 'Push', 1, 50, 6]
		]);
		await startPull(page, seeded.path);
		await press(option(page, /^Curl/u));
		await expect(box(page, 'Kg')).toHaveValue('10');
		await press(add(page));
		await expect(progress(page, '1 of 2')).toBeVisible();
		if (from === 'a correction') {
			await press(option(page, /10 × 12/u));
			await expect(button(page, 'Done').last()).toBeVisible();
		}

		await onYesterday(page, /^Pull/u);
		await expect(option(page, /^Push/u)).toBeVisible();
		await expect(option(page, /^Press/u)).toHaveAttribute('aria-expanded', 'true');
		await expect(option(page, /^Curl/u)).toHaveCount(0);
		await expect(box(page, 'Kg')).toHaveValue('50');
		await pause(page);
		await press(add(page));
		await expect
			.poll(async () =>
				(await records(context))
					.filter((rec) => rec.parent === seeded.table && rec.data[seeded.ids[0]] === yesterday())
					.map((rec) => [rec.data[seeded.ids[1]], rec.data[seeded.ids[2]]])
			)
			.toEqual([
				['Press', 'Push'],
				['Press', 'Push']
			]);
	});
}

test('the same session on another day keeps the lift open, at what that day knew', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(option(page, /^Curl/u));
	await box(page, 'Kg').fill('16');
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();

	await onYesterday(page, /^Pull/u);
	await expect(option(page, /^Curl/u)).toHaveAttribute('aria-expanded', 'true');
	// Today's 16 is not yet known on that day.
	await expect(box(page, 'Kg')).toHaveValue('10');
});

test('numbers not added wait for their day while another shows its own session', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request, ['Row', 'Curl'], [], 2, [
		[yesterday(), 'Press', 'Push', 1, 50, 6]
	]);
	await startPull(page, seeded.path);
	await press(option(page, /^Curl/u));
	await box(page, 'Kg').fill('16');

	await onYesterday(page, /^Pull/u);
	await expect(box(page, 'Kg')).toHaveValue('50');
	await page.reload();
	await expect(box(page, 'Kg')).toHaveValue('50');
	await press(option(page, /^Push/u).first());
	await press(page.getByRole('dialog').getByRole('button', { name: 'Today', exact: true }));
	await expect(option(page, /^Curl/u)).toHaveAttribute('aria-expanded', 'true');
	await expect(box(page, 'Kg')).toHaveValue('16');
	await pause(page);
	await press(add(page));
	await expect
		.poll(async () => (await stored(context, seeded.table)).map((row) => row[seeded.ids[4]]))
		.toContain(16);
});

test('a plan turned to another day shows that day’s session', async ({ page, context }) => {
	const seeded = await seedTable(
		context.request,
		'Rounds',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Tour', type: 'choice', choices: choices(['North', 'South']) },
			{ name: 'Stop', type: 'choice', choices: choices(['Farm', 'Mill']) },
			{ name: 'Crates', type: 'number' }
		],
		[
			['2026-01-04', 'North', 'Farm', 10],
			['2026-01-04', 'North', 'Farm', 20],
			['2026-01-03', 'South', 'Mill', 25],
			[yesterday(), 'South', 'Mill', 30]
		],
		([, tour, stop]) => ({ match: [tour, stop] })
	);
	await page.goto(seeded.path);
	await press(button(page, 'North'));
	await press(add(page));
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);

	await press(button(page, /^Date:/u));
	await press(page.getByRole('button', { name: 'Yesterday', exact: true }));
	await expect(button(page, 'South')).toHaveAttribute('aria-pressed', 'true');
	await expect(button(page, 'Mill')).toHaveAttribute('aria-pressed', 'true');
	// The plan is South's of Jan 3, beside what that day logged.
	await expect(
		page.getByRole('group', { name: 'Last time' }).getByRole('button', { name: /25\s*30/u })
	).toBeVisible();
});

test('Ctrl+Z in a box left as the form filled it undoes the row, in a typed one the typing', async ({
	page,
	context
}) => {
	test.skip(onPhone(), 'a phone keeps its keyboard down between rows');
	for (const keep of [false, true]) {
		const seeded = await seedTable(
			context.request,
			`Weight ${keep}`,
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			[['2026-01-04', 80]],
			() => ({ keep })
		);
		await page.goto(seeded.path);
		await box(page, 'Kg').fill('72');
		await page.keyboard.press('Enter');
		await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
		await expect(box(page, 'Kg')).toBeFocused();
		await expect(box(page, 'Kg')).toHaveValue(keep ? '72' : '');

		await page.keyboard.press('Control+z');
		await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(0);
		await page.keyboard.press('Control+Shift+z');
		await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);

		await page.keyboard.press('Control+a');
		await page.keyboard.type('5');
		await page.keyboard.press('Control+z');
		await expect(box(page, 'Kg')).toHaveValue(keep ? '72' : '');
		await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
	}
});

test('the button naming the next lift shows when it takes a tap, and then takes it', async ({
	page,
	context
}) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await pause(page);
	// From here time moves only when told to.
	await page.clock.pauseAt(Date.now() + 60_000);
	await press(add(page));
	const onward = button(page, 'Curl').last();
	await expect(onward).toBeDisabled();
	await page.clock.runFor(350);
	await expect(onward).toBeEnabled();
	await press(onward);
	await expect(option(page, /^Curl/u)).toHaveAttribute('aria-expanded', 'true');

	await expect(add(page)).toBeDisabled();
	await page.clock.runFor(350);
	await expect(add(page)).toBeEnabled();
	await press(add(page));
	await page.clock.resume();
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(3);
});

test('a table with nothing to match on offers no "Last time" line in Display', async ({
	page,
	context
}) => {
	const seeded = await seedTable(
		context.request,
		'Weight',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Kg', type: 'number' }
		],
		[['2026-01-04', 80]]
	);
	await page.goto(seeded.path);
	await viewSettings(page);
	await expect(page.getByRole('group', { name: 'Fields to fill in' })).toBeVisible();
	await expect(page.getByRole('group', { name: '"Last time" matches on' })).toHaveCount(0);
});

test('the rows of a table filled by a service open from its form', async ({
	page,
	context,
	account
}) => {
	const seeded = await seedTable(
		context.request,
		'Readings',
		[
			{ name: 'Date', type: 'date' },
			{ name: 'Kg', type: 'number' }
		],
		[['2026-01-04', 80]]
	);
	syncFromSource(account, 'Readings', ['Kg']);
	await page.goto(seeded.path);
	await press(button(page, /80/u));
	await expect(page.getByRole('dialog')).toContainText('80');
});

test('a slow second tap on Delete adds the set back no more', async ({ page, context }) => {
	const seeded = await correcting(page, context.request);
	const at = (await button(page, 'Delete').filter({ visible: true }).last().boundingBox())!;
	const tap = (): Promise<void> => {
		const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
		return onPhone() ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
	};
	// From here time moves only when told to.
	await page.clock.pauseAt(Date.now() + 60_000);
	await tap();
	await page.clock.runFor(450);
	await tap();
	await page.clock.resume();
	await pause(page);
	expect(await stored(context, seeded.table)).toHaveLength(0);
});

test('an unreadable number left in a correction is named as typed', async ({ page, context }) => {
	const seeded = await seedSets(context.request);
	await startPull(page, seeded.path);
	await press(add(page));
	await press(option(page, /40 × 10/u));
	await box(page, 'Kg').fill('abc');
	await press(button(page, 'Done').last());
	// Said under the box, then in passing once the correction is left.
	await expect(box(page, 'Kg')).toHaveValue('40');
	await expect(page.getByText(/^.abc. isn.t a number\.$/u)).toBeVisible();
});

async function correcting(page: Page, request: APIRequestContext) {
	const seeded = await seedSets(request);
	await startPull(page, seeded.path);
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await pause(page);
	await press(button(page, /^1\b.*40/u));
	await expect(button(page, 'Done').last()).toBeVisible();
	await pause(page);
	return seeded;
}

const sets = async (context: BrowserContext, seeded: Seeded) =>
	(await stored(context, seeded.table))
		.map((row) => `${row[seeded.ids[4]]} × ${row[seeded.ids[5]]}`)
		.toSorted();

async function tapTwice(page: Page, target: Locator): Promise<void> {
	const at = (await target.boundingBox())!;
	const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
	for (let n = 0; n < 2; n++) {
		await (onPhone() ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
	}
}

test('a planned lift tapped during a correction leaves the logged set alone', async ({
	page,
	context
}) => {
	const seeded = await correcting(page, context.request);
	await press(option(page, /^Curl/u));
	await pause(page);
	await box(page, 'Kg').fill('22');
	await box(page, 'Reps').fill('7');
	await press(add(page));
	await expect.poll(() => sets(context, seeded)).toEqual(['22 × 7', '40 × 10']);
});

test('a double tap on Delete in a correction deletes one set and adds none', async ({
	page,
	context
}) => {
	const seeded = await correcting(page, context.request);
	await tapTwice(page, button(page, 'Delete').filter({ visible: true }).last());
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(0);
	await pause(page);
	expect(await stored(context, seeded.table)).toHaveLength(0);
});

test('a value typed in all fields during a correction stays', async ({ page, context }) => {
	const seeded = await correcting(page, context.request);
	await press(button(page, 'All fields'));
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('textbox', { name: 'Reps' }).fill('7');
	await sheet.getByRole('textbox', { name: 'Reps' }).press('Tab');
	await press(sheet.getByRole('button', { name: 'Close' }));
	await expect(sheet).toHaveCount(0);
	const done = button(page, 'Done').filter({ visible: true });
	if ((await done.count()) > 0) await press(done.last());
	await expect.poll(() => sets(context, seeded)).toEqual(['40 × 7']);
});

test('another lift picked during a correction leaves the logged set alone', async ({
	page,
	context
}) => {
	const seeded = await correcting(page, context.request);
	await press(button(page, 'Another lift'));
	await press(page.getByRole('dialog').getByRole('button', { name: /Curl/u }).first());
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await pause(page);
	await box(page, 'Kg').fill('22');
	await box(page, 'Reps').fill('7');
	await press(add(page));
	await expect.poll(() => sets(context, seeded)).toEqual(['22 × 7', '40 × 10']);
});

test('the form takes its lifts in the order their table shows them', async ({ page, context }) => {
	const seeded = await seedSets(context.request, ['Row', 'Curl'], [], 2, [], true);
	await page.goto(seeded.path);
	await press(button(page, /^Pull/u));
	await expect(option(page, /^(Row|Curl)/u)).toHaveText([/Curl/u, /Row/u]);
	await expect(box(page, 'Kg')).toHaveValue('10');
});

test('the small chart waits for typing to stop', async ({ page, context }) => {
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Life');
		commit(base.changes);
		const made = filled(
			ws,
			commit,
			base.id,
			'Weigh',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Kg', type: 'number' }
			],
			[
				['2026-01-05', 70],
				['2026-01-06', 72]
			]
		);
		commit(createView(ws, made.id, { name: 'Trend', type: 'chart', config: {} }).changes);
		const entry = createView(ws, made.id, { name: 'Add one', type: 'entry', config: {} });
		commit(entry.changes);
		return tablePath(made.id, entry.id);
	});
	await page.goto(path);
	const mini = page.locator('[data-chart-mini]');
	const shape = (): Promise<string> => mini.locator('svg').innerHTML();
	const drawn = await shape();
	await box(page, 'Kg').fill('71');
	await press(add(page));
	await expect.poll(shape).not.toBe(drawn);
	const before = await shape();
	await press(button(page, /\b71\b/u).last());
	await expect(button(page, 'Done')).toBeVisible();
	await mini.evaluate((node) => {
		const seen: string[] = [];
		(window as unknown as { seen: string[] }).seen = seen;
		new MutationObserver(() => {
			const shape = node.querySelector('svg')?.innerHTML;
			if (shape !== undefined && shape !== seen.at(-1)) seen.push(shape);
		}).observe(node, { subtree: true, childList: true, attributes: true });
	});

	await box(page, 'Kg').fill('');
	await box(page, 'Kg').pressSequentially('90.5', { delay: 150 });
	await expect.poll(shape).not.toBe(before);
	expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toHaveLength(1);
});
