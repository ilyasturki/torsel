import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext } from '@playwright/test';

import {
	addField,
	createBase,
	createTable,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import {
	cell,
	expect,
	pick,
	seed,
	tablePath,
	test,
	toastButton,
	writtenElsewhere,
	newRowButton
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

test('a row sheet edits in place, each change undoable, and walks the rows', async ({
	page,
	context,
	account
}) => {
	void account;
	await page.goto(await seedFilms(context.request));
	await page.getByRole('button', { name: 'Open row' }).first().click();
	const sheet = page.getByRole('dialog', { name: 'Dune' });
	await expect(sheet).toBeVisible();
	await expect(sheet.getByLabel('Rating')).not.toBeFocused();
	await expect(sheet.getByRole('button', { name: 'Save' })).toHaveCount(0);

	await sheet.getByRole('textbox', { name: 'Rating' }).fill('9');
	await sheet.getByLabel('Title').click();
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

	await sheet.getByRole('button', { name: 'Next row' }).click();
	const next = page.getByRole('dialog', { name: 'Alien' });
	await expect(next.getByLabel('Title')).toHaveValue('Alien');
	await expect(next.getByRole('button', { name: 'Next row' })).toBeDisabled();
	await next.getByRole('textbox', { name: 'Rating' }).fill('7');
	await page.keyboard.press('Escape');
	await expect(next).toHaveCount(0);
	await expect(cell(page, '7')).toBeVisible();

	await page.getByRole('button', { name: 'Open row' }).last().click();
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
	await page.getByRole('button', { name: 'Open row' }).last().click();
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
	await page.getByRole('button', { name: 'Open row' }).first().click();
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
	await page.getByRole('button', { name: 'Open row' }).first().click();
	const sheet = page.getByRole('dialog', { name: 'Dune' });
	await expect(sheet.getByLabel('Rating')).toHaveValue('8');

	await writtenElsewhere(context.request, 8, 5);
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	// The open sheet hides the grid from the accessibility tree.
	await expect(
		page.getByRole('gridcell', { name: '5', exact: true, includeHidden: true })
	).toHaveCount(1);
	await page.reload();

	await expect(cell(page, 'Dune')).toBeVisible();
	await expect(cell(page, '5')).toBeVisible();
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
	await page.getByRole('button', { name: 'Open row' }).click();
	const sheet = page.getByRole('dialog', { name: 'Dishes' });
	await sheet.getByLabel('Done').click();
	await sheet.getByLabel('Who').click();
	await page.getByRole('combobox').last().fill('Iv');
	await page.getByRole('option', { name: 'Ivy' }).click();
	await page.reload();
	await page.getByRole('button', { name: 'Open row' }).click();
	await expect(sheet.getByLabel('Done')).toBeChecked();
	await expect(sheet.getByLabel('Who')).toHaveValue('Ivy');
	await page.keyboard.press('Escape');

	await newRowButton(page).click();
	const added = page.getByRole('dialog');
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
	// The photo field has an "Add" of its own, above the dialog's.
	await added.getByRole('button', { name: 'Add', exact: true }).last().click();
	await expect(added).toHaveCount(0);
	await expect(cell(page, 'Laundry')).toBeVisible();
});
