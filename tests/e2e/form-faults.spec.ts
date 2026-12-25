import type { BrowserContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	updateRecord,
	type FieldSpec
} from '../../src/lib/core/actions.ts';
import { DELETED, type Rec, type Value } from '../../src/lib/core/model.ts';
import names from '../../src/lib/i18n/names.ts';
import { expect, seed, tablePath, test } from './harness.ts';

const press = (target: Locator): Promise<void> =>
	test.info().project.name === 'phone' ? target.tap() : target.click();
const choices = (list: string[]) => list.map((name) => ({ name, color: null }));
const form = (page: Page): Locator => page.getByRole('group', { name: 'New row' });

async function stored(context: BrowserContext, table: string): Promise<Rec['data'][]> {
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await response.json()) as { records: Rec[] };
	return records
		.filter((rec) => rec.kind === 'row' && rec.parent === table && !rec.data[DELETED])
		.map((rec) => rec.data);
}

/** One table with its form, holding one row of today. */
function seedForm(context: BrowserContext, fields: FieldSpec[], row: Value[]) {
	return seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Outings');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Visits', fields, () => defaultViews(names.en));
		commit(table.changes);
		const ids = table.fieldIds;
		const config = { provider: 'places', near: null, map: { address: ids[1] } };
		commit(updateRecord(ws, ids[0], { lookup: config as unknown as Value }));
		commit(
			insertRows(ws, table.id, [Object.fromEntries(row.map((value, at) => [ids[at], value]))])
				.changes
		);
		const view = createView(ws, table.id, { name: 'Log', type: 'entry', config: {} });
		commit(view.changes);
		return { path: tablePath(table.id, view.id), table: table.id, ids };
	});
}

test.beforeEach(({ account }) => {
	void account;
});

test('a suggestion picked while correcting a row fills that row, not the next one', async ({
	page,
	context
}) => {
	const { path, table, ids } = await seedForm(
		context,
		[
			{ name: 'Name', type: 'text' },
			{ name: 'Address', type: 'text' }
		],
		['Chez Ancien', '1 rue Vieille']
	);
	await page.route('**/api/lookup**', (route) =>
		route.fulfill({
			json: new URL(route.request().url()).pathname.endsWith('/item')
				? {
						item: { title: 'Chez Nouveau', values: { address: '4 rue Neuve' } },
						attribution: []
					}
				: {
						items: [{ id: 'p1', title: 'Chez Nouveau', subtitle: '4 rue Neuve' }],
						attribution: []
					}
		})
	);
	await page.goto(path);
	const name = form(page).getByRole('combobox', { name: 'Name' });

	await press(page.getByRole('main').getByText('Chez Ancien'));
	await expect(name).toHaveValue('Chez Ancien');
	await name.fill('Chez Nou');
	await press(page.getByRole('option', { name: /^Chez Nouveau/u }));
	await expect
		.poll(async () => (await stored(context, table)).map((row) => row[ids[1]]))
		.toEqual(['4 rue Neuve']);

	await press(page.getByRole('button', { name: 'Done', exact: true }).filter({ visible: true }));
	await expect(name).toHaveValue('');
	await expect(page.getByTestId('entry-filled')).toHaveCount(0);
});

/** A log taking its tasks from another table, grouped by a link to a third. */
function seedLog(context: BrowserContext, projects: string[], grouped = true) {
	return seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Work');
		commit(base.changes);
		const table = (name: string, fields: FieldSpec[]) => {
			const made = createTable(ws, base.id, name, fields, () => defaultViews(names.en));
			commit(made.changes);
			return made;
		};
		const fill = (made: ReturnType<typeof table>, rows: Value[][]) => {
			const added = insertRows(
				ws,
				made.id,
				rows.map((row) => Object.fromEntries(row.map((v, at) => [made.fieldIds[at], v])))
			);
			commit(added.changes);
			return added.ids;
		};
		const groups = table('Projects', [{ name: 'Name', type: 'text' }]);
		const made = fill(
			groups,
			projects.map((name) => [name])
		);
		const tasks = table('Tasks', [
			{ name: 'Task', type: 'text' },
			{ name: 'Project', type: 'link', target: groups.id },
			{ name: 'Kind', type: 'choice', choices: choices(['Hand']) }
		]);
		fill(
			tasks,
			made.map((id, at) => [`Task ${at + 1}`, id, 'Hand'])
		);
		const log = table('Time', [
			{ name: 'Task', type: 'link', target: tasks.id },
			{ name: 'Project', type: 'link', target: groups.id },
			{ name: 'Date', type: 'date' }
		]);
		const [what, under] = log.fieldIds;
		const entry = createView(ws, log.id, {
			name: 'Track',
			type: 'entry',
			config: {
				fields: [what, under],
				source: {
					field: what,
					table: tasks.id,
					name: tasks.fieldIds[0],
					where: { field: tasks.fieldIds[1], equals: under }
				}
			}
		});
		commit(entry.changes);
		if (!grouped) commit(updateRecord(ws, under, { [DELETED]: true }));
		return { path: tablePath(log.id, entry.id), table: log.id, date: log.fieldIds[2] };
	});
}

test('a day picked above the form leaves the row under correction its own', async ({
	page,
	context
}) => {
	const { path, table, date } = await seedLog(context, ['Garden', 'Kitchen']);
	const days = async () =>
		(await stored(context, table)).map((row) => String(row[date]).slice(0, 10)).sort();
	const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
	const add = () => press(button('Add').filter({ visible: true }).last());
	await page.goto(path);

	await press(button(/^Garden/u));
	await add();
	await expect.poll(days).toHaveLength(1);
	const [today] = await days();
	await press(button(/^1\b/u));
	await press(form(page).getByRole('button', { name: /^Garden/u }));
	await press(page.getByRole('dialog').getByRole('button', { name: 'Yesterday', exact: true }));
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await add();
	const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
	await expect.poll(days).toEqual([yesterday, today]);
});

test('two groups of one name are offered once', async ({ page, context }) => {
	await page.goto((await seedLog(context, ['Garden', 'Garden'])).path);
	await expect(page.getByRole('button', { name: /^Garden/u })).toHaveCount(1);
});

test('choices stay once the field grouping them is deleted', async ({ page, context }) => {
	await page.goto((await seedLog(context, ['Garden', 'Kitchen'], false)).path);
	await expect(page.getByRole('button', { name: /^Task 1/u })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Task 2/u })).toBeVisible();
});

test('two views of one name both show in the table menu', async ({ page, context }) => {
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Outings');
		commit(base.changes);
		const table = createTable(ws, base.id, 'Visits', [{ name: 'Name', type: 'text' }], () =>
			defaultViews(names.en)
		);
		commit(table.changes);
		for (let at = 0; at < 2; at += 1) {
			commit(createView(ws, table.id, { name: 'Same', type: 'list', config: {} }).changes);
		}
		return tablePath(table.id);
	});
	await page.goto(path);

	await press(page.getByRole('banner').getByRole('button', { name: 'More' }));
	await expect(
		page
			.getByRole('menuitem', { name: 'Same' })
			.or(page.getByRole('dialog').getByRole('link', { name: 'Same' }))
	).toHaveCount(2);
});
