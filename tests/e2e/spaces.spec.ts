import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	addField,
	createBase,
	createTable,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	expect,
	menuItem,
	mint,
	nameTable,
	rpc,
	seed,
	signIn,
	tableList,
	tableMenu,
	tablePath,
	test,
	toastButton,
	undo
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';

const rows = (page: Page): Locator => page.locator('main a[data-home-row]');
const row = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });
const tab = (page: Page, name: string): Locator => page.getByRole('tab', { name, exact: true });
const dialog = (page: Page): Locator => page.getByRole('dialog');

const SPACES = { Sport: ['Lifts', 'Weigh-ins'], Perso: ['Films', 'Expenses'] };

function seedSpaces(request: APIRequestContext, spaces: Record<string, string[]> = SPACES) {
	return seed(request, (ws, commit) => {
		const ids: Record<string, string> = {};
		for (const [space, tables] of Object.entries(spaces)) {
			const base = createBase(ws, space);
			commit(base.changes);
			ids[space] = base.id;
			for (const name of tables) {
				const table = createTable(ws, base.id, name, [{ name: 'Name', type: 'text' }], () =>
					defaultViews(names.en)
				);
				commit(table.changes);
				commit(insertRows(ws, table.id, [{ [table.fieldIds[0]]: `${name} one` }]).changes);
				ids[name] = table.id;
			}
		}
		return ids;
	});
}

/** A long press where there is a finger, a right click where there is a mouse. */
async function hold(page: Page, target: Locator): Promise<void> {
	if (!onPhone()) return target.click({ button: 'right' });
	// A sheet still sliding out would pass for the one this opens.
	await expect(dialog(page)).toHaveCount(0);
	const box = await target.boundingBox();
	if (box === null) throw new Error('nothing to hold');
	const touch = await page.context().newCDPSession(page);
	await touch.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
	});
	await expect(dialog(page).or(page.getByRole('menu'))).toBeVisible();
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await touch.detach();
}

const synced = (page: Page) =>
	page.waitForResponse((response) => response.url().endsWith('/api/sync') && response.ok());

async function count(request: APIRequestContext, space: string, table: string): Promise<string> {
	const answer = await rpc(request, await mint(request), 'query', {
		base: space,
		sql: `select count(*) as n from "${table}"`
	});
	return answer.content[0].text;
}

test('a line closes every row of the home', async ({ page, context, account }) => {
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');
	await expect(rows(page)).toHaveCount(SPACES.Sport.length);

	const lines = await rows(page).evaluateAll((found) =>
		found.map((link) =>
			[link, link.closest('li') ?? link].some(
				(box) => getComputedStyle(box).borderBottomWidth !== '0px'
			)
		)
	);
	expect(lines).toEqual(SPACES.Sport.map(() => true));
});

test('spaces are tabs over their own tables, and the last one is remembered', async ({
	page,
	context,
	account
}) => {
	void account;
	const ids = await seedSpaces(context.request);
	await page.goto('/app');

	await expect(page.getByRole('tab')).toHaveText(['Sport', 'Perso']);
	await expect(rows(page)).toContainText(['Lifts', 'Weigh-ins']);
	await tab(page, 'Perso').click();
	await expect(rows(page)).toContainText(['Films', 'Expenses']);

	await page.reload();
	await expect(tab(page, 'Perso')).toHaveAttribute('aria-selected', 'true');

	await page.goto(tablePath(ids.Lifts));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
	await page.goto('/app');
	await expect(tab(page, 'Sport')).toHaveAttribute('aria-selected', 'true');
});

test('one space shows no tabs, and many scroll sideways', async ({ page, context, account }) => {
	void account;
	await seedSpaces(context.request, { Sport: ['Lifts'] });
	await page.goto('/app');
	await expect(page.getByRole('heading', { name: 'Sport' })).toBeVisible();
	await expect(page.getByRole('tablist')).toHaveCount(0);

	const many = Array.from({ length: 12 }, (_, at) => `A rather long space ${at + 1}`);
	await seedSpaces(context.request, Object.fromEntries(many.map((name) => [name, []])));
	await page.reload();
	await expect(page.getByRole('tab')).toHaveCount(13);
	await tab(page, many[11]).click();
	await expect(tab(page, many[11])).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a space is made, renamed, moved and deleted, its tables with it until restored', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');

	await hold(page, tab(page, 'Sport'));
	await menuItem(page, 'New space').click();
	await dialog(page).getByRole('textbox').fill('Work');
	await dialog(page).getByRole('textbox').press('Enter');
	await expect(tab(page, 'Work')).toHaveAttribute('aria-selected', 'true');
	await expect(rows(page)).toHaveCount(0);

	await hold(page, tab(page, 'Work'));
	await menuItem(page, 'Rename').click();
	await dialog(page).getByRole('textbox').fill('Office');
	await dialog(page).getByRole('textbox').press('Enter');
	await expect(tab(page, 'Office')).toBeVisible();

	await hold(page, tab(page, 'Office'));
	await menuItem(page, 'Move left').click();
	await expect(page.getByRole('tab')).toHaveText(['Sport', 'Office', 'Perso']);

	await hold(page, tab(page, 'Perso'));
	await menuItem(page, 'Delete').click();
	const asked = page.getByRole('dialog', { name: 'Delete “Perso”?' });
	await expect(asked).toContainText('Its 2 tables go with it.');
	await asked.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('tab')).toHaveText(['Sport', 'Office']);

	await toastButton(page, 'Undo').click();
	await tab(page, 'Perso').click();
	await expect(rows(page)).toContainText(['Films', 'Expenses']);
});

test('deleting a space says which fields elsewhere use its data', async ({
	page,
	context,
	account
}) => {
	void account;
	await seed(context.request, (ws, commit) => {
		const tables = ['Sport', 'Perso'].map((name) => {
			const base = createBase(ws, name);
			commit(base.changes);
			const table = createTable(ws, base.id, `${name} list`, [{ name: 'Name', type: 'text' }], () =>
				defaultViews(names.en)
			);
			commit(table.changes);
			return table.id;
		});
		commit(addField(ws, tables[0], { name: 'Film', type: 'link', target: tables[1] }).changes);
	});
	await page.goto('/app');
	const asking = (space: string) => page.getByRole('dialog', { name: `Delete “${space}”?` });

	await hold(page, tab(page, 'Perso'));
	await menuItem(page, 'Delete').click();
	await expect(asking('Perso')).toContainText('1 field in another space uses its data.');
	await expect(page.getByRole('dialog', { name: 'Perso', exact: true })).toHaveCount(0);
	await asking('Perso').getByRole('button', { name: 'Cancel' }).click();
	await hold(page, tab(page, 'Sport'));
	await menuItem(page, 'Delete').click();
	await expect(asking('Sport')).toContainText('Its 1 table goes with it.');
	await expect(asking('Sport')).not.toContainText('another space');
});

test('a home figure that is a bare number says its field', async ({ page, context, account }) => {
	void account;
	await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Sport');
		commit(base.changes);
		for (const [name, field] of [
			['Pushups', 'Reps'],
			['Weight', 'kg']
		]) {
			const table = createTable(
				ws,
				base.id,
				name,
				[
					{ name: 'Day', type: 'date' },
					{ name: field, type: 'number' }
				],
				() => defaultViews(names.en)
			);
			commit(table.changes);
			const [day, amount] = table.fieldIds;
			commit(insertRows(ws, table.id, [{ [day]: '2026-03-02', [amount]: 42 }]).changes);
		}
	});
	await page.goto('/app');

	await expect(row(page, 'Pushups')).toContainText(/Reps\s*42/);
	await expect(row(page, 'Weight')).toContainText('42 kg');
	await expect(row(page, 'Weight')).not.toContainText(/kg\s*42/);
});

test('renaming a space leaves the tabs in sight', async ({ page, context, account }) => {
	test.skip(!onPhone(), 'only a phone’s sheet closes over the toast’s place');
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');

	await hold(page, tab(page, 'Sport'));
	await menuItem(page, 'Rename').click();
	const name = dialog(page).getByRole('textbox');
	await name.fill('Training');
	// Slowed so that the closing sheet, its field still focused, is where the toast lands.
	await page.addStyleTag({ content: ':root { --slow: 10s }' });
	await name.press('Enter');
	const toast = page.getByRole('status').filter({ hasText: 'Training' });
	await expect(toast).toBeVisible();
	await page.evaluate(
		() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
	);
	const under = (await tab(page, 'Training').boundingBox())!;
	expect((await toast.boundingBox())!.y).toBeGreaterThan(under.y + under.height);
});

test('a table is put higher in its space, and stays there', async ({ page, context, account }) => {
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');

	if (onPhone()) {
		await hold(page, row(page, 'Weigh-ins'));
		await menuItem(page, 'Move up').click();
	} else {
		await row(page, 'Weigh-ins').dragTo(row(page, 'Lifts'));
	}
	await expect(rows(page)).toContainText(['Weigh-ins', 'Lifts']);
	await page.reload();
	await expect(rows(page)).toContainText(['Weigh-ins', 'Lifts']);
});

test('a table moves to another space by hand, with its rows', async ({
	page,
	context,
	account
}) => {
	const ids = await seedSpaces(context.request);
	await page.goto('/app');

	await hold(page, row(page, 'Lifts'));
	await menuItem(page, 'Move to…').click();
	await dialog(page).getByRole('button', { name: 'Perso' }).click();
	await expect(rows(page)).toHaveCount(1);
	await tab(page, 'Perso').click();
	await expect(rows(page)).toContainText(['Films', 'Expenses', 'Lifts']);

	await page.goto(tablePath(ids.Lifts));
	await tableMenu(page, 'Move to…');
	await dialog(page).getByRole('button', { name: 'New space' }).click();
	await dialog(page).getByRole('textbox').fill('Gym');
	const sent = synced(page);
	await dialog(page).getByRole('textbox').press('Enter');
	await sent;

	const other = await context.browser()!.newContext(test.info().project.use);
	await signIn(other, account);
	const elsewhere = await other.newPage();
	await elsewhere.goto('/app');
	await tab(elsewhere, 'Gym').click();
	await expect(rows(elsewhere)).toContainText(['Lifts']);
	expect(await count(context.request, 'Gym', 'Lifts')).toContain('"rows":[[1]]');
	await other.close();
});

test('a table moved and brought back can still be taken back', async ({
	page,
	context,
	account: _account
}) => {
	await seedSpaces(context.request);
	await page.goto('/app');
	let sent = synced(page);
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page, 'TEST plans');
	await sent;

	sent = synced(page);
	await tableMenu(page, 'Move to…');
	await dialog(page).getByRole('button', { name: 'Perso' }).click();
	await sent;
	await expect.poll(() => count(context.request, 'Perso', 'TEST plans')).toContain('"rows"');

	sent = synced(page);
	await undo(page);
	await sent;
	await expect.poll(() => count(context.request, 'Sport', 'TEST plans')).toContain('"rows"');

	await undo(page);
	await expect
		.poll(
			async () =>
				(await rpc(context.request, await mint(context.request), 'list_bases', {})).content[0].text
		)
		.not.toContain('TEST plans');
});

test('on a desk, a table dragged onto a space goes there', async ({ page, context, account }) => {
	test.skip(onPhone(), 'a fine pointer');
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');

	await row(page, 'Lifts').dragTo(tab(page, 'Perso'));
	await expect(rows(page)).toHaveCount(1);
	await tab(page, 'Perso').click();
	await expect(row(page, 'Lifts')).toBeVisible();
});

test('a table an assistant moves shows in its new space', async ({ page, context, account }) => {
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');
	await expect(rows(page)).toHaveCount(2);

	const answer = await rpc(context.request, await mint(context.request), 'move', {
		base: 'Sport',
		table: 'Lifts',
		to: 'Perso'
	});
	expect(answer.isError).not.toBe(true);
	await page.reload();
	await expect(rows(page)).toHaveCount(1);
	await tab(page, 'Perso').click();
	await expect(row(page, 'Lifts')).toBeVisible();
});

test('two spaces made offline reach another device with every row', async ({
	page,
	context,
	account
}) => {
	const ids = await seedSpaces(context.request, {
		Tables: ['Lifts', 'Weigh-ins', 'Films', 'Expenses']
	});
	await page.goto('/app');
	await expect(rows(page)).toHaveCount(4);
	await context.setOffline(true);

	await hold(page, row(page, 'Films'));
	await menuItem(page, 'Move to…').click();
	await dialog(page).getByRole('button', { name: 'New space' }).click();
	await dialog(page).getByRole('textbox').fill('Perso');
	await dialog(page).getByRole('textbox').press('Enter');
	await expect(tab(page, 'Perso')).toBeVisible();
	await hold(page, row(page, 'Expenses'));
	await menuItem(page, 'Move to…').click();
	await dialog(page).getByRole('button', { name: 'Perso' }).click();
	await hold(page, tab(page, 'Tables'));
	await menuItem(page, 'Rename').click();
	await dialog(page).getByRole('textbox').fill('Sport');
	const sent = synced(page);
	await dialog(page).getByRole('textbox').press('Enter');
	await context.setOffline(false);
	await sent;

	const other = await context.browser()!.newContext(test.info().project.use);
	await signIn(other, account);
	const elsewhere = await other.newPage();
	await elsewhere.goto('/app');
	await expect(elsewhere.getByRole('tab')).toHaveText(['Sport', 'Perso']);
	await expect(rows(elsewhere)).toContainText(['Lifts', 'Weigh-ins']);
	await tab(elsewhere, 'Perso').click();
	await expect(rows(elsewhere)).toContainText(['Films', 'Expenses']);
	for (const table of ['Lifts', 'Weigh-ins']) {
		expect(await count(context.request, 'Sport', table)).toContain('"rows":[[1]]');
	}
	for (const table of ['Films', 'Expenses']) {
		expect(await count(context.request, 'Perso', table)).toContain('"rows":[[1]]');
	}
	await elsewhere.goto(tablePath(ids.Films));
	await expect(elsewhere.getByRole('heading', { name: 'Films' })).toBeVisible();
	await other.close();
});

test('the list of tables puts the current space first', async ({ page, context, account }) => {
	void account;
	const ids = await seedSpaces(context.request);
	await page.goto(tablePath(ids.Films));

	const list = await tableList(page);
	await expect(list.getByRole('option')).toContainText(['Films', 'Expenses', 'Lifts', 'Weigh-ins']);
});

test('a name taken in the space is refused on the home too', async ({ page, context, account }) => {
	void account;
	await seedSpaces(context.request);
	await page.goto('/app');

	await hold(page, row(page, 'Weigh-ins'));
	await menuItem(page, 'Rename table').click();
	await dialog(page).getByRole('textbox').fill('lifts');
	await dialog(page).getByRole('textbox').press('Enter');
	await expect(page.getByText('A table named "Lifts" already exists.')).toBeVisible();
	await expect(rows(page)).toContainText(['Lifts', 'Weigh-ins']);
});

test('a moved table keeps its address when its first space is deleted', async ({
	page,
	context,
	account
}) => {
	void account;
	const ids = await seedSpaces(context.request);
	await page.goto('/app');
	await hold(page, row(page, 'Lifts'));
	await menuItem(page, 'Move to…').click();
	await dialog(page).getByRole('button', { name: 'Perso' }).click();
	await hold(page, tab(page, 'Sport'));
	await menuItem(page, 'Delete').click();
	await page
		.getByRole('dialog', { name: 'Delete “Sport”?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	const sent = synced(page);
	await seedSpaces(context.request, { Work: ['Lifts'] });
	await page.reload();
	await sent;

	await tab(page, 'Perso').click();
	await row(page, 'Lifts').click();
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
	const first = page.url();
	await page.goto('/app');
	await tab(page, 'Work').click();
	await row(page, 'Lifts').click();
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
	expect(page.url()).not.toBe(first);
	expect(ids.Lifts).toBeTruthy();
});

test('on a wide touch screen, a long press opens a row’s actions rather than dragging it', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'a finger');
	void account;
	await page.setViewportSize({ width: 1024, height: 768 });
	await seedSpaces(context.request);
	await page.goto('/app');

	await expect(row(page, 'Lifts')).toHaveAttribute('draggable', 'false');
	await hold(page, row(page, 'Lifts'));
	await expect(menuItem(page, 'Move to…')).toBeVisible();
});
