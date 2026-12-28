import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	addField,
	createBase,
	createTable,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import { Hlc } from '../../src/lib/core/clock.ts';
import { DELETED } from '../../src/lib/core/model.ts';
import type { Rec } from '../../src/lib/core/model.ts';
import {
	cell,
	expect,
	seed,
	tablePath,
	test,
	toastButton,
	writtenElsewhere,
	RETRY_RESET,
	newRowButton,
	openRowButtons,
	newRowFields,
	showRows
} from './harness.ts';

function seedFilms(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Films');
		commit(base.changes);
		const films = createTable(
			ws,
			base.id,
			'Films',
			[
				{ name: 'Title', type: 'text' },
				{
					name: 'Status',
					type: 'choice',
					choices: [
						{ name: 'watched', color: 'amber' },
						{ name: 'to watch', color: 'orange' }
					]
				},
				{ name: 'Rating', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		commit(films.changes);
		const [title, status, rating] = films.fieldIds;
		commit(
			insertRows(ws, films.id, [
				{ [title]: 'Dune', [status]: 'watched', [rating]: 8 },
				{ [title]: 'Alien', [status]: 'to watch', [rating]: null }
			]).changes
		);
		return tablePath(films.id);
	});
}

const onPhone = (): boolean => test.info().project.name === 'phone';

/** Opens a row by its title: a phone lists the newest first, the grid as they were added. */
const openerOf = (page: Page, title: string): Locator =>
	onPhone()
		? page.locator('[data-row]').filter({ hasText: title }).getByRole('button')
		: page.getByRole('row').filter({ hasText: title }).getByRole('button', { name: 'Open row' });

test('a row sheet edits in place, each change undoable, and walks the rows', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedFilms(context.request));
	await openerOf(page, 'Dune').click();
	const sheet = page.getByRole('dialog', { name: 'Dune' });
	await expect(sheet).toBeVisible();
	await expect(sheet.getByLabel('Rating', { exact: true })).not.toBeFocused();
	await expect(sheet.getByRole('button', { name: 'Save' })).toHaveCount(0);

	await sheet.getByRole('textbox', { name: 'Rating' }).fill('9');
	await sheet.getByLabel('Title', { exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Row changed');
	await expect(cell(page, '9')).toBeVisible();
	await expect(sheet).toBeVisible();

	await sheet
		.getByRole('group', { name: 'Status' })
		.getByRole('button', { name: 'to watch' })
		.click();
	await expect(cell(page, 'to watch')).toHaveCount(2);
	await toastButton(page, 'Undo').click();
	await expect(cell(page, 'watched')).toBeVisible();

	// From Dune to Alien: the next row of the grid, the one before on a phone.
	const onward = onPhone() ? 'Previous row' : 'Next row';
	await sheet.getByRole('button', { name: onward }).click();
	const next = page.getByRole('dialog', { name: 'Alien' });
	await expect(next.getByLabel('Title', { exact: true })).toHaveValue('Alien');
	await expect(next.getByRole('button', { name: onward })).toBeDisabled();
	await next.getByRole('textbox', { name: 'Rating' }).fill('7');
	await page.keyboard.press('Escape');
	await expect(next).toHaveCount(0);
	await expect(cell(page, '7')).toBeVisible();

	await openerOf(page, 'Alien').click();
	await page.getByRole('dialog').getByRole('button', { name: 'More' }).click();
	await page.getByRole('menuitem', { name: 'Delete row' }).click();
	await expect(cell(page, 'Alien')).toHaveCount(0);
});

test('a row sheet shares the form controls and leaves empty fields quiet', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedFilms(context.request));
	await openerOf(page, 'Alien').click();
	const sheet = page.getByRole('dialog', { name: 'Alien' });
	const rating = sheet.getByRole('textbox', { name: 'Rating' });
	await expect(rating).toHaveValue('');
	await expect(sheet.getByPlaceholder('Rating')).toHaveCount(0);

	await sheet.getByRole('button', { name: 'Rating plus' }).click();
	await sheet.getByRole('button', { name: 'Rating plus' }).click();
	await expect(rating).toHaveValue('2');
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(cell(page, '2')).toBeVisible();
	await page.reload();
	await expect(cell(page, '2')).toBeVisible();
});

test('an address a formula builds opens from beside the text it reads', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Outings');
		commit(base.changes);
		const places = createTable(
			ws,
			base.id,
			'Places',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Street', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		commit(places.changes);
		const [name, street] = places.fieldIds;
		commit(
			addField(ws, places.id, {
				name: 'Map',
				type: 'formula',
				expr: `'https://maps.google.com/?q=' || replace({{${street}}}, ' ', '+')`
			}).changes
		);
		commit(insertRows(ws, places.id, [{ [name]: 'Bakery', [street]: '3 Elm Street' }]).changes);
		return tablePath(places.id);
	});
	await page.goto(path);
	await openRowButtons(page).first().click();
	const sheet = page.getByRole('dialog', { name: 'Bakery' });
	const link = sheet.getByRole('link', { name: 'Open in Maps' });
	await expect(link).toHaveAttribute('href', 'https://maps.google.com/?q=3+Elm+Street');
	await expect(link).toHaveAttribute('target', '_blank');
	await expect(sheet.getByText('Map', { exact: true })).toHaveCount(0);
});

test('a value written elsewhere survives a sheet left open on the row', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedFilms(context.request));
	await openerOf(page, 'Dune').click();
	const sheet = page.getByRole('dialog', { name: 'Dune' });
	await expect(sheet.getByLabel('Rating', { exact: true })).toHaveValue('8');

	await writtenElsewhere(context.request, 8, 5);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	// The open sheet hides the grid from the accessibility tree.
	await expect(
		onPhone()
			? cell(page, '5')
			: page.getByRole('gridcell', { name: '5', exact: true, includeHidden: true })
	).toHaveCount(1);
	await page.reload();

	await expect(cell(page, 'Dune')).toBeVisible();
	await expect(cell(page, '5')).toBeVisible();
});

async function deletedElsewhere(request: APIRequestContext, title: string): Promise<void> {
	const sync = async (push: Rec[]) =>
		(await (
			await request.post('/api/sync', { ...RETRY_RESET, data: { watermark: 0, push } })
		).json()) as { records: Rec[] };
	const rec = (await sync([])).records.find(
		(one) => one.kind === 'row' && Object.values(one.data).includes(title)
	)!;
	await sync([
		{ ...rec, data: { [DELETED]: true }, clocks: { [DELETED]: new Hlc('other').tick() } }
	]);
}

test('a row deleted elsewhere under its typed sheet is said, not dropped in silence', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedFilms(context.request));
	await openerOf(page, 'Dune').click();
	await page
		.getByRole('dialog', { name: 'Dune' })
		.getByLabel('Title', { exact: true })
		.fill('Dune, part two');

	await deletedElsewhere(context.request, 'Dune');
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect(
		onPhone()
			? cell(page, 'Dune')
			: page.getByRole('gridcell', { name: 'Dune', exact: true, includeHidden: true })
	).toHaveCount(0);
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

	await expect(
		page.getByText('The row “Dune” was deleted in the meantime. Your change to it wasn’t kept.')
	).toBeVisible();
});

test('a tick, a searched link and a new row’s photo are saved from the sheet', async ({
	page,
	context,
	account
}) => {
	void account;
	const names8 = ['Ana', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay', 'Gus', 'Ivy'];
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const people = createTable(ws, base.id, 'People', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(people.changes);
		commit(
			insertRows(
				ws,
				people.id,
				names8.map((name) => ({ [people.fieldIds[0]]: name }))
			).changes
		);
		const chores = createTable(
			ws,
			base.id,
			'Chores',
			[
				{ name: 'Chore', type: 'text' },
				{ name: 'Done', type: 'check' },
				{ name: 'Who', type: 'link', target: people.id },
				{ name: 'Photo', type: 'image' }
			],
			() => defaultViews(names.en)
		);
		commit(chores.changes);
		commit(insertRows(ws, chores.id, [{ [chores.fieldIds[0]]: 'Dishes' }]).changes);
		return tablePath(chores.id);
	});
	await page.goto(path);
	await openRowButtons(page).click();
	const sheet = page.getByRole('dialog', { name: 'Dishes' });
	await sheet.getByLabel('Done', { exact: true }).click();
	await sheet.getByLabel('Who', { exact: true }).click();
	await page.getByRole('combobox').last().fill('Iv');
	await page.getByRole('option', { name: 'Ivy' }).click();
	await page.reload();
	await openRowButtons(page).click();
	await expect(sheet.getByLabel('Done', { exact: true })).toBeChecked();
	await expect(sheet.getByLabel('Who', { exact: true })).toHaveValue('Ivy');
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	await newRowButton(page).click();
	const added = newRowFields(page);
	await added.getByLabel('Chore').fill('Laundry');
	await added.locator('input[type="file"]:not([capture])').setInputFiles({
		name: 'sock.png',
		mimeType: 'image/png',
		buffer: Buffer.from(
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
			'base64'
		)
	});
	await expect(added.locator('img')).toBeVisible();
	// The photo field has an "Add" of its own, above the row's.
	if (onPhone()) {
		await page.getByRole('button', { name: 'Add', exact: true }).last().click();
		await showRows(page);
	} else {
		await added.getByRole('button', { name: 'Add', exact: true }).last().click();
		await expect(added).toHaveCount(0);
	}
	await expect(cell(page, 'Laundry')).toBeVisible();
});
