import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	createView,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	allTables,
	expect,
	expectListed,
	expectView,
	openSettings,
	newView,
	openAsk,
	openTable,
	askPanel,
	askAddsDeadlift,
	RETRY_RESET,
	seed,
	seedLifts,
	switchView,
	tableList,
	tableMenu,
	tablePath,
	test,
	viewSettings,
	newRowButton,
	nameTable
} from './harness.ts';

function seedTwoTables(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const lifts = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Date', type: 'date' },
				{ name: 'Reps', type: 'number' },
				{ name: 'Kg', type: 'number', step: 2.5 }
			],
			() => defaultViews(names.en)
		);
		commit(lifts.changes);
		commit(
			insertRows(ws, lifts.id, [
				{ [lifts.fieldIds[0]]: '2026-10-30', [lifts.fieldIds[1]]: 8, [lifts.fieldIds[2]]: 1234.5 }
			]).changes
		);
		const chart = createView(ws, lifts.id, {
			name: 'Volume',
			type: 'chart',
			config: { kind: 'bar', x: lifts.fieldIds[0], agg: 'sum', y: lifts.fieldIds[2] }
		});
		commit(chart.changes);
		const weight = createTable(ws, base.id, 'Weight', [{ name: 'Kg', type: 'number' }], () =>
			defaultViews(names.en)
		);
		commit(weight.changes);
		return { lifts: lifts.id, weight: weight.id, entry: lifts.viewIds[1], chart: chart.id };
	});
}

test('the root page renders on the server and links into the app', async ({ page }) => {
	const response = await page.goto('/');
	expect(await response?.text()).toContain('A spreadsheet you just ask.');
	await expect(
		page.getByRole('main').getByRole('link', { name: 'Start now' }).first()
	).toHaveAttribute('href', '/app');
});

test('the app shows no logo and serves its manifest and icons', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto('/app');
	await expect(page.getByRole('heading', { name: 'Tables' })).toBeVisible();
	await expect(page.getByRole('img', { name: 'Torsel' })).toHaveCount(0);

	for (const rel of ['manifest', 'apple-touch-icon']) {
		const href = await page.locator(`link[rel="${rel}"]`).getAttribute('href');
		const response = await context.request.get(href ?? '', RETRY_RESET);
		expect(response.status(), rel).toBe(200);
	}

	const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
	const manifest = await (await context.request.get(manifestHref ?? '', RETRY_RESET)).json();
	await page.goto(manifest.start_url);
	await expect(page.getByRole('heading', { name: 'Tables' })).toBeVisible();
});

test('a first table asks for its name, with no base to name', async ({ page, account }) => {
	void account;
	await page.goto('/app');
	await expect(page.getByText('No tables yet.')).toBeVisible();

	await page.getByRole('button', { name: 'New table' }).first().click();

	await nameTable(page);
	await expect(page).toHaveURL(/\/app\/t\//u);
	await expectListed(page, 'Table 1');

	await allTables(page).click();
	await expect(page.getByRole('link', { name: /Table 1/u }).first()).toBeVisible();
	await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('the header list changes the table and its menu what is shown', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();

	await switchView(page, 'Entry');
	await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
	await switchView(page, 'Volume');
	await expect(page).toHaveURL(new RegExp(`${tablePath('Lifts', 'Volume')}$`, 'u'));
	await expect(page.getByRole('img', { name: /per Date/u })).toBeVisible();

	await openTable(page, 'Weight');
	await expect(page.getByRole('heading', { name: 'Weight' })).toBeVisible();
	await expect(page.getByText('0 rows')).toBeVisible();
});

test('bases group the home only once there is more than one', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedTwoTables(context.request);
	await page.goto('/app');
	const lifts = page.locator('main a[data-home-row]').filter({ hasText: 'Lifts' });
	await expect(lifts).toBeVisible();
	const group = page.getByRole('heading', { level: 2 });
	await expect(group).toHaveCount(0);

	await openSettings(page);
	await page.getByRole('button', { name: 'New base' }).click();
	await page.getByRole('textbox', { name: 'New base' }).fill('Money');
	await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
	await page.getByRole('banner').getByRole('link', { name: 'Back' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// A base with no table has no lines to head.
	await expect(group).toHaveText(['Tables']);
});

test('the table list filters as it is typed in, and opens with Ctrl P', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Tables');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Lifts', [{ name: 'Reps', type: 'number' }], () =>
			defaultViews(names.en)
		);
		commit(table.changes);
		const rows = Array.from({ length: 40 }, (_, reps) => ({ [table.fieldIds[0]]: reps }));
		commit(insertRows(ws, table.id, rows).changes);
		for (const name of ['Body weight', 'Expenses', 'Reading list']) {
			commit(
				createTable(ws, base.id, name, [{ name: 'Value', type: 'text' }], () =>
					defaultViews(names.en)
				).changes
			);
		}
		return { lifts: table.id };
	});
	await page.goto(tablePath(lifts));
	await expect(page.locator('tbody tr').nth(39)).toBeAttached();

	const list = await tableList(page);
	await expect(list.getByRole('option', { name: 'Lifts' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await page.getByRole('combobox', { name: 'Jump to a table' }).fill('read');
	await expect(list.getByRole('option', { name: 'Reading list' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(list.getByRole('option', { name: 'Expenses' })).toHaveCount(0);
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	await expect(list).toBeHidden();

	if (test.info().project.name === 'desktop') {
		await page.keyboard.press('Control+p');
		await page.keyboard.type('body');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('heading', { name: 'Body weight' })).toBeVisible();
	}

	await (await tableList(page)).getByRole('option', { name: 'All tables' }).click();
	await expect(page).toHaveURL(/\/app$/u);
});

test('the assistant stays out of the way until it is opened', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();

	const input = page.getByPlaceholder('Ask about your tables');
	await expect(input).toBeHidden();

	await openAsk(page);
	await expect(input).toBeVisible();
	// On touch, opening leaves the keyboard down.
	if (test.info().project.name !== 'phone') await expect(input).toBeFocused();
	await expect(page.getByText('On Lifts, Rows')).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(input).toBeHidden();

	await page.keyboard.press('Control+k');
	await expect(input).toBeVisible();
});

test('Escape closes the table list and leaves the Ask panel open', async ({
	page,
	context,
	account
}) => {
	test.skip(test.info().project.name === 'phone', 'on a phone the Ask panel covers the header');
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	const input = page.getByPlaceholder('Ask about your tables');
	await openAsk(page);
	await expect(input).toBeVisible();

	const list = page.getByRole('listbox', { name: 'Tables' });
	await page.getByRole('banner').getByRole('heading').getByRole('button').click();
	await page.keyboard.press('Escape');
	await expect(list).toBeHidden();
	await expect(input, 'before the search takes the focus').toBeVisible();

	await tableList(page);
	await expect(page.getByRole('combobox', { name: 'Jump to a table' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(list).toBeHidden();
	await expect(input, 'from the search').toBeVisible();
});

test('a sheet focuses its first field and never drops a half-filled row', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));

	await newRowButton(page).click();
	const dialog = page.getByRole('dialog');
	// A phone's date opens a drawer, so the keyboard goes to the first field typed in.
	const first = test.info().project.name === 'phone' ? 'Reps' : 'Date';
	await expect(dialog.getByLabel(first, { exact: true })).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);

	await newRowButton(page).click();
	await dialog.getByLabel('Reps').fill('12');

	await page.keyboard.press('Escape');
	await expect(dialog.getByText('Discard your changes?')).toBeVisible();
	await page.getByRole('button', { name: 'Keep editing' }).click();
	await expect(dialog.getByLabel('Reps')).toHaveValue('12');

	await page.mouse.click(2, 2);
	await expect(dialog.getByText('Discard your changes?')).toBeVisible();
	await expect(dialog.getByLabel('Reps')).toHaveValue('12');

	await page.getByRole('button', { name: 'Discard' }).click();
	await expect(dialog).toHaveCount(0);
});

test('the closed assistant gives the shell no room to slide sideways', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	const heading = page.getByRole('heading', { name: 'Lifts' });
	await expect(heading).toBeVisible();
	const before = await heading.boundingBox();

	await page
		.locator('aside[aria-label="Ask"]')
		.evaluate((panel) => panel.scrollIntoView({ inline: 'end' }));

	expect(await heading.boundingBox()).toEqual(before);
});

test('a sheet and the assistant keep room under their buttons', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));

	const gapBelow = async (outer: Locator, inner: Locator): Promise<number> => {
		await expect(inner).toBeVisible();
		const [outerBox, innerBox] = await Promise.all([outer.boundingBox(), inner.boundingBox()]);
		return (
			(outerBox?.y ?? 0) + (outerBox?.height ?? 0) - (innerBox?.y ?? 0) - (innerBox?.height ?? 0)
		);
	};

	await openAsk(page);
	const composer = page
		.locator('form')
		.filter({ has: page.getByPlaceholder('Ask about your tables') });
	expect(
		await gapBelow(composer, composer.getByRole('button', { name: 'Send', exact: true }))
	).toBeGreaterThan(0);
	await page.keyboard.press('Escape');

	await newRowButton(page).click();
	const sheet = page.getByRole('dialog');
	expect(
		await gapBelow(sheet, sheet.getByRole('button', { name: 'Add', exact: true }))
	).toBeGreaterThan(0);
});

test('a table still on its way offers no home button to tap', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	const answer = Promise.withResolvers<void>();
	await page.route('**/api/sync', async (route) => {
		await answer.promise;
		await route.continue();
	});
	await page.goto(tablePath(lifts));
	const more = page.getByRole('banner').getByRole('button', { name: 'More' });

	await expect(page.getByRole('link', { name: /^(All tables|Back)$/u }).first()).toBeVisible();
	await expect(more).toBeHidden();
	answer.resolve();
	await expect(more).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
});

test('the table menu renames the table, opens Display and adds cards', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	const dialog = page.getByRole('dialog');

	await tableMenu(page, 'Rename table');
	const name = page.getByRole('textbox', { name: 'Table name' });
	await expect(name, 'the closing menu leaves the focus in the name').toBeFocused();
	await page.keyboard.type('Sets');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Sets' })).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Table renamed');

	await viewSettings(page);
	await expect(dialog.getByRole('heading', { name: 'Display' })).toBeVisible();
	await page
		.getByRole('dialog', { name: 'Display' })
		.getByRole('button', { name: 'Close' })
		.click();
	await expect(dialog).toHaveCount(0);

	await newView(page, 'List');
	await expectView(page, 'List');
});

test('the table menu hangs from its button on desktop and is a sheet on a phone', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));

	const more = page.getByRole('button', { name: 'More' });
	await more.click();
	if (test.info().project.name === 'phone') {
		await expect(page.getByRole('dialog', { name: 'Lifts' })).toBeVisible();
		await expect(page.getByRole('menu')).toHaveCount(0);
		return;
	}

	const menu = page.getByRole('menu');
	await expect(menu.getByRole('menuitem')).toHaveText([
		/^\s*Rows\s*Alt\+1\s*$/u,
		/^\s*Form\s*Alt\+2\s*$/u,
		/^\s*Volume\s*Alt\+3\s*$/u,
		/^\s*Filter\s*$/u,
		/^\s*Sort\s*$/u,
		/^\s*Colours\s*$/u,
		/^\s*Display\s*$/u,
		/^\s*New chart\s*$/u,
		/^\s*Share\s*$/u,
		/^\s*More\s*$/u,
		/^\s*Delete table\s*$/u
	]);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	const [button, list] = await Promise.all([more.boundingBox(), menu.boundingBox()]);
	expect(
		Math.abs((list?.x ?? 0) + (list?.width ?? 0) - (button?.x ?? 0) - (button?.width ?? 0))
	).toBeLessThan(2);
	expect(list?.y ?? 0).toBeGreaterThan(button?.y ?? 0);

	await page.keyboard.press('End');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('menuitem', { name: 'Rename table' })).toBeVisible();
	await page.keyboard.press('Escape');
	if ((await page.getByRole('menu').count()) > 0) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);

	await more.click();
	await expect(menu).toBeVisible();
	const again = await more.boundingBox();
	await page.mouse.click((again?.x ?? 0) + 4, (again?.y ?? 0) + 4);
	await expect(menu).toHaveCount(0);
	await expect(more).toBeFocused();
});

test('Settings opens from the home, and Back returns there', async ({ page, account }) => {
	void account;
	await page.goto('/app');
	await openSettings(page);
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
	await page.getByRole('banner').getByRole('link', { name: 'Back' }).click();
	await expect(page).toHaveURL(/\/app$/u);
});

test('undo takes back the last change, and the keyboard changes the view', async ({
	page,
	context,
	account
}) => {
	test.skip(test.info().project.name === 'phone', 'a phone has no keyboard shortcut');
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();

	await page.keyboard.press('Alt+2');
	await expect(page).toHaveURL(new RegExp(`${tablePath('Lifts', 'Entry')}$`, 'u'));

	await expect(
		page.getByRole('banner').getByRole('button', { name: /^(Undo|Redo)$/u })
	).toHaveCount(0);
	await page.getByRole('button', { name: 'Kg plus' }).click();
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('2 rows')).toBeVisible();
	await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('1 row', { exact: true })).toBeVisible();
});

test('every shortcut shows on the control it stands for', async ({ page, context, account }) => {
	test.skip(test.info().project.name === 'phone', 'a phone has no keyboard shortcut');
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
	const tip = page.getByRole('tooltip').last();

	await page.getByRole('heading', { name: 'Lifts' }).getByRole('button').first().hover();
	await expect(tip).toHaveText(/Jump to a table\s*Ctrl\+P/u);
	await page.getByRole('button', { name: 'Ask', exact: true }).hover();
	await expect(tip).toHaveText('Ctrl+K');
	await expect(page.getByRole('banner')).not.toContainText('Ctrl');
	await page.getByRole('button', { name: 'More' }).hover();
	await expect(tip).toHaveText('More');

	await page.keyboard.press('Alt+2');
	await page.getByRole('button', { name: 'Kg plus' }).click();
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('2 rows')).toBeVisible();
	await page.keyboard.press('Control+z');
	await page.getByRole('status').getByRole('button', { name: 'Redo' }).hover();
	await expect(tip).toHaveText('Ctrl+Shift+Z');
});

test('a number typed in a sheet stays and is saved', async ({ page, context, account }) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));

	await newRowButton(page).click();
	const reps = page.getByRole('dialog').getByLabel('Reps');
	await reps.pressSequentially('12');
	await expect(reps).toHaveValue('12');
	await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();

	await expect(page.getByRole('gridcell', { name: '12', exact: true })).toBeVisible();
});

test('focus comes back where the keyboard left it', async ({ page, context, account }) => {
	test.skip(test.info().project.name === 'phone', 'a phone has no keyboard focus to keep');
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	const grid = page.getByRole('grid');
	await page.getByRole('gridcell', { name: '8', exact: true }).click();
	await expect(grid).toBeFocused();

	await page.keyboard.press('Control+p');
	await expect(page.getByRole('combobox', { name: 'Jump to a table' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(grid).toBeFocused();

	await tableMenu(page, 'Rename table');
	await page.getByRole('textbox', { name: 'Table name' }).fill('Gym');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Gym' }).getByRole('button')).toBeFocused();
	await expect(page.getByRole('combobox', { name: 'Jump to a table' })).toHaveCount(0);

	const undo = page.getByRole('status').getByRole('button', { name: 'Undo' });
	await undo.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('status').getByRole('button', { name: 'Redo' })).toBeFocused();
	await expect(page.getByRole('heading', { name: 'Lifts' })).toBeVisible();
});

test('entry steps a value and adds the row', async ({ page, context, account }) => {
	void account;
	const { lifts, entry } = await seedTwoTables(context.request);
	await page.clock.install();
	await page.goto(tablePath(lifts, entry));

	await page.getByRole('button', { name: 'Reps plus' }).click();
	await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('9');
	// The toast lasts 6s, which a loaded machine can spend before the assertions below run.
	await page.clock.pauseAt(Date.now() + 1000);
	const add = page.getByRole('button', { name: 'Add', exact: true });
	await add.click();

	await expect(page.getByText('2 rows')).toBeVisible();
	await expect(page.getByRole('status')).toContainText('Row added');
	const free = await add.evaluate((button) => {
		const { left, top, width, height } = button.getBoundingClientRect();
		return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
	});
	expect(free, 'the toast leaves Add free for the next row').toBe(true);

	await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('1 row', { exact: true })).toBeVisible();
});

test('entry hints the last row done for the picked key, past rows planned and left blank', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const sets = createTable(
			ws,
			base.id,
			'Sets',
			[
				{ name: 'Date', type: 'date' },
				{
					name: 'Exercise',
					type: 'choice',
					choices: [
						'Squat',
						'Bench',
						'Dip',
						...Array.from({ length: 10 }, (_, i) => `Lift ${i}`)
					].map((name) => ({ name, color: null }))
				},
				{ name: 'Kg', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(sets.changes);
		const [date, exercise, kg, reps] = sets.fieldIds;
		const row = (day: string, name: string, load: number | null, count: number | null) => ({
			[date]: day,
			[exercise]: name,
			[kg]: load,
			[reps]: count
		});
		commit(
			insertRows(ws, sets.id, [
				row('2026-10-19', 'Bench', 67.5, 8),
				row('2026-10-20', 'Squat', 100, 5),
				row('2026-10-21', 'Bench', 70, 8),
				row('2026-10-22', 'Squat', 102.5, 5),
				row('2026-10-24', 'Bench', null, null),
				row('2026-10-24', 'Squat', null, null),
				row('2026-10-24', 'Dip', null, null)
			]).changes
		);
		return { path: tablePath(sets.id, sets.viewIds[1]) };
	});
	await page.goto(path);

	const form = page.getByRole('group', { name: 'New row' });
	const squat = form.getByRole('button', { name: 'Squat', exact: true });
	const kg = page.getByRole('textbox', { name: 'Kg' });
	const reps = page.getByRole('textbox', { name: 'Reps' });
	await expect(
		squat.locator('..').getByRole('button').first(),
		'what was done comes before what was only planned'
	).toHaveText('Squat');
	await squat.click();
	await expect(kg).toHaveValue('');
	await expect(kg).toHaveAttribute('placeholder', '102.5');
	await expect(reps).toHaveAttribute('placeholder', '5');
	await expect(page.getByRole('button', { name: 'Oct 22: 102.5 × 5' })).toBeVisible();

	await reps.fill('6');
	await page.getByRole('button', { name: 'Bench', exact: true }).click();
	await expect(kg).toHaveAttribute('placeholder', '70');
	await expect(reps, 'what was typed stays').toHaveValue('6');

	await page.getByRole('button', { name: 'Oct 21: 70 × 8' }).click();
	await expect(page.getByRole('dialog').getByLabel('Kg')).toHaveValue('70');
});

test.describe('in another locale', () => {
	test.use({ locale: 'de-DE' });

	test('numbers and dates follow the browser', async ({ page, context, account }) => {
		void account;
		const { lifts } = await seedTwoTables(context.request);
		await page.goto(tablePath(lifts));
		await expect(page.getByRole('gridcell', { name: '1234,5', exact: true })).toBeVisible();
		await expect(page.getByRole('gridcell', { name: /30\. Okt/u })).toBeVisible();
	});
});

test('the header keeps Ask’s place: held while the answer is unknown, drawn at once after', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedLifts(context.request);
	let assistant = true;
	let release = (): void => {};
	let held = Promise.resolve();
	const hold = (): void => {
		held = new Promise((settle) => (release = settle));
	};
	await page.route('**/api/health', async (route) => {
		await held;
		// A reload drops the request it left waiting.
		await (assistant ? route.continue() : route.fulfill({ json: { assistant: false } })).catch(
			() => undefined
		);
	});
	const header = page.getByRole('banner');
	const ask = page.getByRole('button', { name: 'Ask', exact: true });
	const beside = header.getByRole('button', { name: 'More' });
	const settled = async (): Promise<number> => {
		await expect(page.getByRole('main').getByText('Lifts')).toBeVisible();
		await expect(beside).toBeVisible();
		await page.evaluate(() => document.fonts.ready.then(() => undefined));
		return (await beside.boundingBox())?.x ?? 0;
	};

	hold();
	await page.goto('/app');
	const unknown = await settled();
	await expect(ask).toHaveCount(0);
	release();
	await expect(ask).toBeVisible();
	expect(await settled()).toBe(unknown);

	hold();
	await page.reload();
	await expect(ask).toBeVisible();
	expect(await settled()).toBe(unknown);
	release();

	assistant = false;
	await page.reload();
	await expect(ask).toHaveCount(0);
	hold();
	await page.reload();
	await settled();
	await expect(page.getByText('Ask', { exact: true })).toHaveCount(0);
	release();
});

test('the assistant laid over the page takes the toast inside, clear of its field', async ({
	page,
	context,
	account
}) => {
	test.skip(test.info().project.name === 'phone', 'a phone has no header beside the panel');
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.setViewportSize({ width: 1024, height: 800 });
	await page.goto(tablePath(lifts));
	await openAsk(page);
	const panel = askPanel(page);
	const field = panel.getByRole('textbox', { name: 'Ask about your tables' });
	await expect(field).toBeFocused();

	await tableMenu(page, 'New cards');

	const toast = panel
		.getByRole('status')
		.filter({ has: page.getByRole('button', { name: 'Undo' }) });
	await expect(toast).toBeVisible();
	await expect(page.getByRole('status').getByRole('button', { name: 'Undo' })).toHaveCount(1);
	const over = (await toast.boundingBox())!;
	for (const covered of [field, panel.getByRole('button', { name: 'Send', exact: true })]) {
		expect((await covered.boundingBox())!.y).toBeGreaterThanOrEqual(over.y + over.height);
	}
});

test('a toast inside the assistant leaves the end of the thread in sight', async ({
	page,
	context,
	account
}) => {
	test.skip(test.info().project.name === 'phone', 'a phone has no header beside the panel');
	void account;
	const lifts = await seedLifts(context.request);
	await page.setViewportSize({ width: 1024, height: 340 });
	await page.goto(lifts);
	await askAddsDeadlift(page, context.request);
	const thread = page.getByTestId('thread');
	const below = (): Promise<number> =>
		thread.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
	// The assistant's own toast has gone, and the thread has more than it shows.
	await expect(askPanel(page).getByRole('status')).toHaveCount(0);
	expect(await thread.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
	expect(await below()).toBeLessThan(2);

	// A toast that comes with no change to the thread.
	await thread.click();
	await page.keyboard.press('Control+Shift+z');

	await expect(askPanel(page).getByRole('status')).toBeVisible();
	// Short of the toast's own lifetime, after which the thread has its room again.
	await expect.poll(below, { timeout: 2000 }).toBeLessThan(2);
});

test('opening Ask puts the cursor in its field, and leaves a touch keyboard down', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	// With motion off the panel is visible at once, which is when focusing its field cannot fail.
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.goto(tablePath(lifts));
	const field = askPanel(page).getByRole('textbox', { name: 'Ask about your tables' });

	await openAsk(page);
	await expect(field).toBeVisible();
	if (test.info().project.name === 'phone') {
		// Two frames, past any focus asked for after the panel opened.
		await page.evaluate(
			() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
		);
		await expect(field).not.toBeFocused();
		return;
	}
	await expect(field).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(field).toBeHidden();
	await page.keyboard.press('Control+k');
	await expect(field).toBeFocused();
});

test('a screen of a table is a link: a Ctrl click opens it in a new tab', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(tablePath(lifts));
	// The address by id gives way to the one by name.
	await expect(page).toHaveURL(/\/app\/t\/lifts$/u);
	const here = page.url();
	const banner = page.getByRole('banner');
	await banner.getByRole('button', { name: 'More', exact: true }).click();
	const form = page
		.getByRole('menu')
		.or(page.getByRole('dialog'))
		.getByRole(test.info().project.name === 'phone' ? 'link' : 'menuitem', { name: /^Form/u });
	await expect(form).toHaveAttribute('href', /\/app\/t\/lifts\/entry$/u);

	const opened = context.waitForEvent('page');
	await form.click({ modifiers: ['Control'] });
	await expect(await opened).toHaveURL(/\/app\/t\/lifts\/entry$/u);
	await expect(page).toHaveURL(here);
});

test('a chart has one way back, to the screen that opened it', async ({
	page,
	context,
	account
}) => {
	void account;
	const { lifts } = await seedTwoTables(context.request);
	await page.goto(`${tablePath(lifts)}/entry`);
	await page.locator('[data-chart-mini]').click();
	await expect(page).toHaveURL(/\/app\/t\/lifts\/volume$/u);

	const back = page.getByRole('banner').getByRole('link', { name: 'Lifts', exact: true });
	await expect(back).toHaveCount(1);
	await back.click();
	await expect(page).toHaveURL(/\/app\/t\/lifts\/entry$/u);
});
