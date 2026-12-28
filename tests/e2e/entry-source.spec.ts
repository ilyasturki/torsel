import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	type FieldSpec
} from '../../src/lib/core/actions.ts';
import { DELETED, type Rec, type Value } from '../../src/lib/core/model.ts';
import {
	expect,
	pick,
	mint,
	rpc,
	seed,
	signIn,
	tablePath,
	test,
	toastButton,
	viewSettings,
	undo
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());
const choices = (list: string[]) => list.map((name) => ({ name, color: null }));

const button = (page: Page, name: string | RegExp): Locator =>
	page.getByRole('button', { name, exact: typeof name === 'string' });
const box = (page: Page, name: string): Locator => page.getByRole('textbox', { name });
const add = (page: Page): Locator => button(page, 'Add');
const form = (page: Page): Locator => page.getByRole('group', { name: 'New row' });
const progress = (page: Page, of: string): Locator => page.getByRole('img', { name: of });

/** The same row again: a tap too close to the last counts as its double. */
async function addAgain(page: Page, then: string): Promise<void> {
	await expect(async () => {
		await press(add(page));
		await expect(progress(page, then)).toBeVisible({ timeout: 1000 });
	}).toPass();
}

/** The next option, tapped until it opens: too close to the last add, a tap counts as its double. */
async function goOn(page: Page, to: string, field: string, value: string): Promise<void> {
	await expect(async () => {
		if ((await box(page, field).inputValue()) !== value) await press(button(page, to).last());
		await expect(box(page, field)).toHaveValue(value, { timeout: 1000 });
	}).toPass();
}

/** The table's live rows as the server holds them, seeded history (by its day) left out. */
async function stored(context: BrowserContext, table: string): Promise<Rec['data'][]> {
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await response.json()) as { records: Rec[] };
	return records
		.filter((rec) => rec.kind === 'row' && rec.parent === table && !rec.data[DELETED])
		.map((rec) => rec.data)
		.filter((data) => !Object.values(data).includes('2026-01-05'));
}

/** A shop list and the log of what was bought, the log's form left unset. */
function seedShops(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const table = (name: string, fields: FieldSpec[], rows: Value[][]) => {
			const made = createTable(ws, base.id, name, fields, () => defaultViews(names.en));
			commit(made.changes);
			commit(
				insertRows(
					ws,
					made.id,
					rows.map((row) => Object.fromEntries(row.map((v, at) => [made.fieldIds[at], v])))
				).changes
			);
			return made;
		};
		const shops = choices(['Market', 'Bakery']);
		table(
			'Items',
			[
				{ name: 'Item', type: 'text' },
				{ name: 'Shop', type: 'choice', choices: shops },
				{ name: 'Price', type: 'number' }
			],
			[
				['Milk', 'Market', 2],
				['Bread', 'Bakery', 3],
				['Eggs', 'Market', 4]
			]
		);
		const buys = table(
			'Buys',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Item', type: 'choice', choices: [] },
				{ name: 'Shop', type: 'choice', choices: shops },
				{ name: 'Price', type: 'number' }
			],
			[]
		);
		const entry = createView(ws, buys.id, { name: 'Shopping', type: 'entry', config: {} });
		commit(entry.changes);
		const [date, item, shop, price] = buys.fieldIds;
		return { path: tablePath(buys.id, entry.id), table: buys.id, date, item, shop, price };
	});
}

/** Tasks by project, and a log whose form already takes its tasks from them. */
function seedProjects(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Work');
		commit(base.changes);
		const projects = choices(['Garden', 'Kitchen']);
		const tasks = createTable(
			ws,
			base.id,
			'Tasks',
			[
				{ name: 'Task', type: 'text' },
				{ name: 'Project', type: 'choice', choices: projects },
				{ name: 'Blocks', type: 'number' },
				{ name: 'Minutes', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(tasks.changes);
		const [task, project, blocks, minutes] = tasks.fieldIds;
		const made = insertRows(
			ws,
			tasks.id,
			[
				['Weed', 'Garden', 2, 30],
				['Paint', 'Kitchen', 1, 60],
				['Water', 'Garden', 1, 10]
			].map(([a, b, c, d]) => ({ [task]: a, [project]: b, [blocks]: c, [minutes]: d }))
		);
		commit(made.changes);
		const log = createTable(
			ws,
			base.id,
			'Time',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Task', type: 'link', target: tasks.id },
				{ name: 'Project', type: 'choice', choices: projects },
				{ name: 'Block', type: 'number' },
				{ name: 'Minutes', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(log.changes);
		const [date, what, under, block, spent] = log.fieldIds;
		// Past days, enough for Block to read as the number of the day's row.
		const [weed, , water] = made.ids;
		commit(
			insertRows(
				ws,
				log.id,
				(
					[
						[weed, 1],
						[weed, 2],
						[water, 1],
						[water, 2]
					] as const
				).map(([id, at]) => ({
					[date]: '2026-01-05',
					[what]: id,
					[under]: 'Garden',
					[block]: at,
					[spent]: id === weed ? 30 : 10
				}))
			).changes
		);
		const entry = createView(ws, log.id, {
			name: 'Track',
			type: 'entry',
			config: {
				// The date left off the form, as a log filled today usually has it.
				fields: [what, under, block, spent],
				source: {
					field: what,
					table: tasks.id,
					name: task,
					where: { field: project, equals: under },
					count: blocks,
					starts: [{ field: spent, from: minutes }]
				}
			}
		});
		commit(entry.changes);
		return {
			path: tablePath(log.id, entry.id),
			tasks: tasks.id,
			table: log.id,
			task,
			project,
			date,
			what,
			under,
			block,
			spent
		};
	});
}

test.beforeEach(async ({ account }) => {
	void account;
});

test('a connected tool sets where the choices come from, and is refused what cannot be', async ({
	page,
	context
}) => {
	test.skip(onPhone(), 'the protocol is the same whatever the screen');
	const seeded = await seedProjects(context.request);
	const token = await mint(context.request);
	const update = (source: unknown) =>
		rpc(context.request, token, 'update_view', {
			base: 'Work',
			table: 'Time',
			view: 'Track',
			config: { source }
		});
	const wanted = {
		field: 'Task',
		table: 'Tasks',
		where: { field: 'Project', equals: 'Project' },
		count: 'Blocks',
		starts: [{ field: 'Minutes', from: 'Minutes' }]
	};

	expect((await update(null)).isError).toBeFalsy();
	for (const refused of [
		{ ...wanted, field: 'Minutes' },
		{ field: 'Task', table: 'Time' },
		{ ...wanted, table: 'Nowhere' },
		{ ...wanted, where: { field: 'Nothing', equals: 'Project' } }
	]) {
		expect((await update(refused)).isError, JSON.stringify(refused)).toBe(true);
	}
	expect((await update(wanted)).isError).toBeFalsy();

	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await expect(form(page).getByRole('button', { name: /^Weed/u })).toBeVisible();
	await expect(form(page).getByRole('button', { name: /^Water/u })).toBeVisible();
	await expect(form(page).getByRole('button', { name: /^Paint/u })).toHaveCount(0);
	await press(form(page).getByRole('button', { name: /^Weed/u }));
	await expect(box(page, 'Minutes')).toHaveValue('30');
});

test('set by hand, a shop brings its articles, each at its price, and stays for the day', async ({
	page,
	context,
	browser,
	account
}) => {
	const seeded = await seedShops(context.request);
	await page.goto(seeded.path);
	await expect(button(page, 'Market')).toBeVisible();
	await viewSettings(page);
	const settings = page.getByRole('dialog');
	await pick(settings.getByRole('combobox', { name: 'Choices from another table' }), 'Item');
	await pick(settings.getByRole('combobox', { name: 'Table', exact: true }), 'Items');
	await page.keyboard.press('Escape');
	await expect(settings).toHaveCount(0);

	await expect(page.getByRole('heading', { name: 'Today’s shop' })).toBeVisible();
	await press(button(page, 'Market'));
	// The articles of that shop alone, in the order of their own table.
	await expect(page.getByRole('img', { name: /^\d+ of \d+$/u })).toHaveCount(2);
	await expect(button(page, /Bread/u)).toHaveCount(0);
	await expect(box(page, 'Price')).toHaveValue('2');
	await box(page, 'Price').fill('2.5');
	await press(add(page));
	await expect(progress(page, '1 of 1')).toHaveCount(1);
	await goOn(page, 'Eggs', 'Price', '4');

	await press(button(page, 'Another item'));
	await page.getByRole('dialog').getByRole('textbox', { name: 'Item' }).fill('Olives');
	await press(page.getByRole('dialog').getByRole('button', { name: 'Olives', exact: true }));
	await expect(form(page).getByRole('button', { name: /^Olives/u })).toHaveAttribute(
		'aria-expanded',
		'true'
	);
	await box(page, 'Price').fill('6');
	await press(add(page));
	await expect
		.poll(async () => (await stored(context, seeded.table)).map((row) => row[seeded.item]))
		.toEqual(['Milk', 'Olives']);

	// Another device knows the day's shop without being told.
	const elsewhere = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(elsewhere, account);
	const other = await elsewhere.newPage();
	await other.goto(seeded.path);
	await expect(other.getByRole('button', { name: /^Market/u })).toBeVisible();
	await expect(other.getByRole('img', { name: '1 of 1' })).toHaveCount(2);
	await elsewhere.close();
});

test('tasks of a project are planned in blocks, and a new one stays with its project', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await expect(box(page, 'Minutes')).toHaveValue('30');
	await expect(button(page, /Paint/u)).toHaveCount(0);
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await expect(box(page, 'Minutes')).toHaveValue('30');
	await addAgain(page, '2 of 2');
	// Done: the next one to do takes the place of the add.
	await goOn(page, 'Water', 'Minutes', '10');

	await press(button(page, 'Another task'));
	await page.getByRole('dialog').getByRole('textbox', { name: 'Task' }).fill('Prune');
	await press(page.getByRole('dialog').getByRole('button', { name: 'Prune', exact: true }));
	await expect(form(page).getByRole('button', { name: /^Prune/u })).toHaveAttribute(
		'aria-expanded',
		'true'
	);
	await box(page, 'Minutes').fill('15');
	await press(add(page));
	await expect
		.poll(async () =>
			(await stored(context, seeded.tasks))
				.filter((row) => row[seeded.task] === 'Prune')
				.map((row) => row[seeded.project])
		)
		.toEqual(['Garden']);
});

test('a logged row is corrected in place, and deleting it can be undone', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await addAgain(page, '2 of 2');
	await press(form(page).getByRole('button', { name: /^Weed/u }));

	const first = button(page, /^1\b.*30/u);
	await press(first);
	await box(page, 'Minutes').fill('45');
	await expect
		.poll(async () =>
			(await stored(context, seeded.table)).map((row) => Number(row[seeded.spent])).sort()
		)
		.toEqual([30, 45]);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await press(button(page, 'Delete'));
	const rest = async () =>
		(await stored(context, seeded.table))
			.map((row) => [row[seeded.block], row[seeded.spent]])
			.sort((a, b) => Number(a[0]) - Number(b[0]));
	// What followed takes its number.
	await expect.poll(rest).toEqual([[1, 30]]);
	await press(toastButton(page, 'Undo'));
	await expect.poll(rest).toEqual([
		[1, 45],
		[2, 30]
	]);
});

test('yesterday is one tap from today, and a form left open moves to the new day', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	const now = new Date();
	const night = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59);
	const day = (back: number): string =>
		new Date(night - back * 86_400_000).toISOString().slice(0, 10);
	await page.clock.install({ time: night });
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await press(button(page, /^Garden/u));
	await press(page.getByRole('dialog').getByRole('button', { name: 'Yesterday', exact: true }));
	// The day picked, the drawer is gone.
	await expect(page.getByRole('dialog')).toHaveCount(0);
	// The project stays with the day chosen.
	await expect(button(page, /^Garden/u)).toContainText(/Garden .*/u);
	await press(add(page));
	await expect
		.poll(async () =>
			(await stored(context, seeded.table)).map((row) => String(row[seeded.date]).slice(0, 10))
		)
		.toEqual([day(1)]);

	await page.clock.fastForward('02:00');
	// A new day: the project is asked again.
	await expect(page.getByRole('heading', { name: 'Today’s project' })).toBeVisible();
});

test('a row logged with no network counts at once and reaches the server later', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await context.setOffline(true);
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await context.setOffline(false);
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
});

/** Twice at the same place, as a finger that bounces: the screen is not looked at in between. */
async function twice(page: Page, target: Locator): Promise<void> {
	await target.scrollIntoViewIfNeeded();
	const at = (await target.boundingBox())!;
	const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
	for (let tap = 0; tap < 2; tap += 1) {
		if (onPhone()) await page.touchscreen.tap(x, y);
		else await page.mouse.click(x, y);
	}
}

test('after an undone new task, the next row does not link to the one undone', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await press(button(page, 'Another task'));
	await page.getByRole('dialog').getByRole('textbox', { name: 'Task' }).fill('Prune');
	await press(page.getByRole('dialog').getByRole('button', { name: 'Prune', exact: true }));
	await box(page, 'Minutes').fill('15');
	await press(add(page));
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
	await undo(page);
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(0);
	await addAgain(page, '1 of 2');

	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
	const [row] = await stored(context, seeded.table);
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await response.json()) as { records: Rec[] };
	const linked = records.find((rec) => rec.id === row![seeded.what]);
	expect(linked?.data[seeded.task]).toBe('Weed');
	expect(linked?.data[DELETED]).toBeFalsy();
});

test('a double tap on « One more » adds one row; a tap elsewhere still counts', async ({
	page,
	context
}) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await addAgain(page, '2 of 2');
	await press(form(page).getByRole('button', { name: /^Weed/u }));
	const logged = (number: number): Locator =>
		form(page).getByRole('button', { name: new RegExp(`^${number}\\b.*30`, 'u') });

	await twice(page, button(page, 'One more'));
	await expect(logged(3)).toBeVisible();
	await expect(button(page, 'Delete')).toHaveCount(0);
	await expect(logged(4)).toHaveCount(0);

	// A held Enter is one add.
	await button(page, 'One more').focus();
	for (let held = 0; held < 3; held += 1) await page.keyboard.down('Enter');
	await page.keyboard.up('Enter');
	await expect(logged(4)).toBeVisible();
	await expect(logged(5)).toHaveCount(0);

	await press(button(page, 'One more'));
	await press(logged(1));
	await expect(button(page, 'Delete')).toBeVisible();
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(5);
});

test('a double tap on Undo does not redo', async ({ page, context }) => {
	const seeded = await seedProjects(context.request);
	await page.goto(seeded.path);
	await press(button(page, /^Garden/u));
	await press(add(page));
	await expect(progress(page, '1 of 2')).toBeVisible();
	await press(form(page).getByRole('button', { name: /^Weed/u }));
	await press(form(page).getByRole('button', { name: /^1\b.*30/u }));
	await press(button(page, 'Delete'));
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(0);

	await twice(page, toastButton(page, 'Undo'));
	await expect(toastButton(page, 'Redo')).toBeVisible();
	await expect.poll(async () => (await stored(context, seeded.table)).length).toBe(1);
	// A later tap redoes.
	await expect(async () => {
		if (await toastButton(page, 'Redo').isVisible()) await press(toastButton(page, 'Redo'));
		expect((await stored(context, seeded.table)).length).toBe(0);
	}).toPass();
});
