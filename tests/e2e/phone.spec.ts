import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows
} from '../../src/lib/core/actions.ts';
import { chartSettings, expect, expectView, newView, seed, tablePath, test } from './harness.ts';

test.beforeEach(() => {
	test.skip(test.info().project.name !== 'phone', 'a phone-sized screen is the point here');
});

function seedSpending(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const spending = createTable(
			ws,
			base.id,
			'Spending',
			[
				{
					name: 'Category',
					type: 'choice',
					choices: [
						{ name: 'groceries', color: null },
						{ name: 'rent', color: null }
					]
				},
				{ name: 'Amount', type: 'number' },
				{ name: 'Count', type: 'number' },
				{ name: 'Note', type: 'text' },
				{ name: 'Shop', type: 'text' },
				{ name: 'Day', type: 'date' }
			],
			() => defaultViews(names.en)
		);
		commit(spending.changes);
		const [category, amount, count, note, shop, day] = spending.fieldIds;
		commit(
			insertRows(
				ws,
				spending.id,
				Array.from({ length: 12 }, (_, index) => ({
					[category]: index % 2 === 0 ? 'groceries' : 'rent',
					[amount]: 10 + index,
					[count]: index,
					[note]: `note ${index}`,
					[shop]: `shop ${index}`,
					[day]: `2026-10-${String(index + 10).padStart(2, '0')}`
				}))
			).changes
		);
		return { table: spending.id, entry: spending.viewIds[1] };
	});
}

/** Scrolls the nearest scrolling ancestor to its end, then says whether `field` sits wholly above `bar`. */
async function clearOf(field: Locator, bar: Locator): Promise<boolean> {
	await field.evaluate((node) => {
		let scroller = node.parentElement;
		while (scroller !== null && scroller.scrollHeight <= scroller.clientHeight) {
			scroller = scroller.parentElement;
		}
		scroller?.scrollTo(0, scroller.scrollHeight);
	});
	const [fieldBox, barBox] = await Promise.all([field.boundingBox(), bar.boundingBox()]);
	return (fieldBox?.y ?? 0) + (fieldBox?.height ?? 0) <= (barBox?.y ?? 0) + 0.5;
}

test('the last field scrolls clear of the button under it', async ({ page, context, account }) => {
	void account;
	const { table, entry } = await seedSpending(context.request);

	await page.goto(tablePath(table, entry));
	const add = page.getByRole('button', { name: 'Add', exact: true });
	const day = page.getByRole('button', { name: /^Day:/u });
	expect(await clearOf(day, add), 'Entry: Day above Add').toBe(true);

	await page.goto(tablePath(table));
	await newView(page, 'Chart');
	await expectView(page, 'Row count');
	await chartSettings(page);
	await page.getByRole('button', { name: 'Line', exact: true }).click();
	await page.getByRole('button', { name: 'Rolling average: No average' }).click();
	const sheet = page.getByRole('dialog', { name: 'Rolling average' });
	const days = sheet.getByRole('textbox', { name: 'Rolling average' });
	expect(await clearOf(days, sheet.getByRole('button', { name: 'Save' })), 'average sheet').toBe(
		true
	);
	await sheet.getByRole('button', { name: 'Close' }).click();

	await page.goto('/app/settings');
	await page.getByRole('button', { name: 'Import' }).click();
	const header = Array.from({ length: 14 }, (_, index) => `column ${index + 1}`).join(',');
	const values = Array.from({ length: 14 }, (_, index) => String(index)).join(',');
	await page.getByLabel('File to import').setInputFiles({
		name: 'wide.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from(`${header}\n${values}\n`)
	});
	const importSheet = page.getByRole('dialog', { name: 'Import' });
	const lastColumn = importSheet.getByRole('combobox', { name: 'Type of column 14' });
	expect(
		await clearOf(lastColumn, importSheet.getByRole('button', { name: 'Import' })),
		'import sheet'
	).toBe(true);
});

test('the keyboard stays down until a field is tapped', async ({ page, context, account }) => {
	void account;
	await seedSpending(context.request);

	await page.goto('/app/settings');
	await page.getByRole('button', { name: 'Import' }).click();
	const sheet = page.getByRole('dialog', { name: 'Import' });
	await expect(sheet).toBeFocused();
	await expect(sheet.getByRole('textbox', { name: 'File or link' })).not.toBeFocused();
	await sheet.getByRole('button', { name: 'Close' }).click();
});

test('a named date stays inside its card', async ({ page, context, account: _account }) => {
	const { table, view } = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const plants = createTable(
			ws,
			base.id,
			'TEST plants',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Photo', type: 'image' },
				{ name: 'Prochain arrosage', type: 'date' }
			],
			() => defaultViews(names.en)
		);
		commit(plants.changes);
		const [name, photo, due] = plants.fieldIds;
		commit(insertRows(ws, plants.id, [{ [name]: 'TEST monstera', [due]: '2027-01-12' }]).changes);
		const cards = createView(ws, plants.id, {
			name: 'TEST cards',
			type: 'list',
			config: { group: null, title: name, cover: photo, show: [due] }
		});
		commit(cards.changes);
		return { table: plants.id, view: cards.id };
	});

	await page.goto(tablePath(table, view));
	await expect(page.getByText('TEST monstera')).toBeVisible();
	await page.screenshot({ path: test.info().outputPath('cards.png') });
	const cover = await page.getByRole('button', { name: 'Untitled' }).first().boundingBox();
	const date = await page
		.getByText(/Jan 12, 2027|12 Jan 2027/u)
		.first()
		.boundingBox();
	expect(date!.x + date!.width).toBeLessThanOrEqual(cover!.x + cover!.width + 0.5);
});
