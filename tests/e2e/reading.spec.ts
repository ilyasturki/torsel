import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import type { Value, ViewConfig } from '../../src/lib/core/model.ts';
import { expect, seed, tablePath, test } from './harness.ts';

function seedRooms(
	request: APIRequestContext,
	grid: (fields: string[]) => ViewConfig = () => ({})
) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Home');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Rooms',
			[
				{ name: 'Room', type: 'text' },
				{ name: 'Cost', type: 'currency' },
				{ name: 'Area', type: 'number', unit: 'm²' },
				{ name: 'Works', type: 'number' },
				{ name: 'Publication date', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [room, cost, area, works, date] = table.fieldIds;
		commit(
			insertRows(ws, table.id, [
				{ [room]: 'Kitchen', [cost]: 123456.5, [area]: 45, [works]: 3, [date]: 'May' },
				{ [room]: 'Bathroom', [cost]: 250, [area]: 6, [works]: 1, [date]: 'June' }
			]).changes
		);
		const view = ws.views(table.id).find((one) => one.type === 'grid');
		if (view !== undefined) {
			commit(updateRecord(ws, view.id, { config: grid(table.fieldIds) as Value }));
		}
		const list = createView(ws, table.id, {
			name: 'Cards',
			type: 'list',
			config: { group: null, title: room, show: [area, cost, works] }
		});
		commit(list.changes);
		return { grid: tablePath(table.id), list: tablePath(table.id, list.id) };
	});
}

const header = (page: Page, name: string) =>
	page.getByRole('grid').getByRole('columnheader', { name, exact: true });

test('a total keeps its figure on one line, and its word only where it fits whole', async ({
	page,
	context,
	account
}) => {
	void account;
	const fitted = await seedRooms(context.request, ([, cost]) => ({ totals: { [cost]: 'sum' } }));
	await page.goto(fitted.grid);
	if (test.info().project.name === 'phone') {
		// A phone's list says its totals at its foot.
		const said = page.getByRole('button', { name: /123,706\.50/u });
		const name = said.getByText(/Sum/u);
		const sum = said.getByText('123,706.50');
		await expect(name).toBeInViewport({ ratio: 0.99 });
		await expect(sum).toBeInViewport({ ratio: 0.99 });
		expect((await name.boundingBox())?.y).toBe((await sum.boundingBox())?.y);
		return;
	}
	const total = page.getByRole('grid').locator('[data-total="Cost"]');
	const word = total.getByText('Sum', { exact: true });
	const figure = total.getByText('123,706.50');

	await expect(word).toBeInViewport({ ratio: 0.99 });
	await expect(figure).toBeInViewport({ ratio: 0.99 });
	expect((await word.boundingBox())?.y).toBe((await figure.boundingBox())?.y);

	const narrow = await seedRooms(context.request, ([, cost]) => ({
		totals: { [cost]: 'sum' },
		widths: { [cost]: 120 }
	}));
	await page.goto(narrow.grid);
	await expect(figure).toBeInViewport({ ratio: 0.99 });
	await expect(word).not.toBeInViewport();
	const line = (await figure.boundingBox())?.height ?? 0;
	expect(line).toBeLessThanOrEqual((await total.boundingBox())?.height ?? 0);

	const tight = await seedRooms(context.request, ([, cost]) => ({
		totals: { [cost]: 'sum' },
		widths: { [cost]: 70 }
	}));
	await page.goto(tight.grid);
	await expect(figure).toHaveCSS('text-overflow', 'ellipsis');
	expect(await figure.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(0);
});

test('sorting takes nothing from the title of its column, nor moves a column', async ({
	page,
	context,
	account
}) => {
	const phone = test.info().project.name === 'phone';
	void account;
	const rooms = await seedRooms(context.request, ([, , , , date]) => ({
		widths: { [date]: 100 }
	}));
	await page.goto(rooms.grid);
	if (phone) {
		// A phone's list has no column: sorting takes nothing from a row's name, nor from the search.
		const rows = page.locator('[data-row]');
		const name = rows.getByText('Kitchen', { exact: true });
		const search = page.getByRole('searchbox', { name: 'Find' });
		await expect(rows.first()).toContainText('Bathroom');
		const before = [(await name.boundingBox())?.width, await search.boundingBox()];

		await page.getByRole('button', { name: 'Sort', exact: true }).click();
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('button', { name: 'Add a sort' }).click();
		await sheet.getByRole('button', { name: 'Ascending' }).click();
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);

		await expect(rows.first()).toContainText('Kitchen');
		expect([(await name.boundingBox())?.width, await search.boundingBox()]).toEqual(before);
		return;
	}
	const column = header(page, 'Publication date');
	const title = column.getByText('Publication date');
	const room = () => title.evaluate((node) => node.clientWidth);
	const before = await room();
	const width = (await column.boundingBox())?.width;

	await column.getByRole('button').click();
	await page.getByRole('menuitem', { name: 'Sort ascending' }).click();

	await expect(column).toHaveAttribute('aria-sort', 'ascending');
	expect(await room()).toBe(before);
	expect((await column.boundingBox())?.width).toBe(width);
});

test('a card names a number that has no unit', async ({ page, context, account }) => {
	const phone = test.info().project.name === 'phone';
	void account;
	const rooms = await seedRooms(context.request);
	await page.goto(rooms.list);

	await expect(page.getByText('Works 3', { exact: true })).toBeVisible();
	await expect(page.getByText('Area 45 m²', { exact: true })).toHaveCount(phone ? 1 : 0);
});
