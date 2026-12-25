import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	createView,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import type { Rec, Value } from '../../src/lib/core/model.ts';
import names from '../../src/lib/i18n/names.ts';
import {
	columnMenu,
	expect,
	pick,
	seed,
	tablePath,
	test,
	toastButton,
	undo,
	gridOnly,
	cell as shownValue,
	openRowButtons,
	expectColumns,
	newRowButton
} from './harness.ts';

const onPhone = (): boolean => test.info().project.name === 'phone';
const press = (target: Locator): Promise<void> => (onPhone() ? target.tap() : target.click());
// The view is named "Add" too, and so is its button in the header; a phone's button is in the foot.
const addButton = (page: Page): Locator =>
	onPhone()
		? page.getByRole('button', { name: 'Add', exact: true }).last()
		: page
				.getByRole('group', { name: 'New row' })
				.getByRole('button', { name: 'Add', exact: true });

const CREDIT = '© OpenStreetMap contributors';

/** The two lookup routes, answered without any provider. */
async function fakeProvider(page: Page): Promise<void> {
	await page.route('**/api/lookup**', (route) => {
		const url = new URL(route.request().url());
		if (url.pathname.endsWith('/item')) {
			return route.fulfill({
				json: {
					item: {
						title: 'Chez Nouveau',
						values: {
							address: '4 rue Neuve',
							city: 'Lille',
							cuisine: 'Italian',
							website: 'https://example.com'
						}
					},
					attribution: [CREDIT]
				}
			});
		}
		const area = url.searchParams.get('scope') === 'area';
		return route.fulfill({
			json: {
				items: area
					? [{ id: 'a1', title: 'Montmartre', subtitle: 'Paris', near: '48.886,2.343' }]
					: [{ id: 'p1', title: 'Chez Nouveau', subtitle: '4 rue Neuve, Lille' }],
				attribution: [CREDIT]
			}
		});
	});
}

type Seeded = { path: string; entry: string };

function seedPlaces(
	request: APIRequestContext,
	set = true,
	nameLast = false,
	cuisines: string[] = []
): Promise<Seeded> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Outings');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Restaurants',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Address', type: 'text' },
				{ name: 'City', type: 'text' },
				{
					name: 'Cuisine',
					type: 'choice',
					choices: cuisines.map((name) => ({ name, color: null }))
				}
			],
			() => defaultViews(names.en)
		);
		commit(table.changes);
		const [name, address, city, cuisine] = table.fieldIds;
		if (set) {
			const lookup = { provider: 'places', near: null, map: { address, city, cuisine } };
			commit(updateRecord(ws, name, { lookup: lookup as unknown as Value }));
		}
		commit(
			insertRows(ws, table.id, [{ [name]: 'Chez Ancien', [address]: '1 rue Vieille' }]).changes
		);
		const view = createView(ws, table.id, {
			name: 'Add',
			type: 'entry',
			config: { fields: nameLast ? [address, city, name] : [name, address, city] }
		});
		commit(view.changes);
		return { path: tablePath(table.id), entry: tablePath(table.id, view.id) };
	});
}

const list = (page: Page): Locator => page.getByRole('listbox', { name: 'Name' });
const outside = (page: Page): Locator => page.getByRole('option', { name: /^Chez Nouveau/u });
const cell = (page: Page, row: number, column: number): Locator =>
	page.locator(`td[id$="-${row}-${column}"]`);
const gridText = (page: Page, name: string): Locator => shownValue(page, name);

async function editCell(page: Page, target: Locator): Promise<Locator> {
	if (onPhone()) {
		await target.tap();
	} else {
		await target.dblclick();
	}
	return page.getByRole('combobox', { name: 'Name' });
}

test('the entry form offers outside names under past ones; one pick fills, one undo takes back', async ({
	page,
	context,
	account
}) => {
	void account;
	const { entry } = await seedPlaces(context.request);
	await fakeProvider(page);
	await page.goto(entry);
	const name = page.getByRole('combobox', { name: 'Name' });

	await name.pressSequentially('Chez');
	await expect(outside(page)).toBeVisible();
	await expect(list(page).getByRole('option')).toHaveText([
		/^Chez Ancien/u,
		/Chez Nouveau.*4 rue Neuve/u
	]);
	await expect(page.getByText(CREDIT)).toBeVisible();
	await name.press('Escape');
	await expect(list(page)).toBeHidden();
	await name.press('Enter');
	await expect(name).toHaveValue('Chez');

	await name.pressSequentially(' No');
	await press(outside(page));
	await expect(name).toHaveValue('Chez Nouveau');
	await expect(
		page
			.getByRole('textbox', { name: 'Address' })
			.or(page.getByRole('combobox', { name: 'Address' }))
	).toHaveValue('4 rue Neuve');
	// A cuisine the field lacks is offered, not taken.
	await expect(page.getByTestId('entry-filled')).toHaveCount(0);
	await press(page.getByRole('button', { name: 'Italian' }));
	await expect(page.getByTestId('entry-filled')).toContainText('Italian');
	await press(addButton(page));
	await press(toastButton(page, 'Undo'));
	await expect(page.getByText('Chez Nouveau')).toHaveCount(0);
});

test('a grid cell and the new row take a pick as one change', async ({
	page,
	context,
	account
}) => {
	gridOnly();
	void account;
	const { path } = await seedPlaces(context.request, true, false, ['italian']);
	await fakeProvider(page);
	await page.goto(path);

	const box = await editCell(page, gridText(page, 'Chez Ancien'));
	await box.fill('Chez Ancie');
	await expect(outside(page)).toBeVisible();
	await box.press('Enter');
	await expect(gridText(page, 'Chez Ancie')).toBeVisible();

	const again = await editCell(page, gridText(page, 'Chez Ancie'));
	await again.fill('Chez Nou');
	await expect(outside(page)).toBeVisible();
	await again.press('ArrowDown');
	await expect(outside(page)).toHaveAttribute('aria-selected', 'true');
	await again.press('Enter');
	await expect(gridText(page, '4 rue Neuve')).toBeVisible();
	await expect(gridText(page, 'Lille')).toBeVisible();
	// An existing choice is filled, spelled as the field has it.
	await expect(gridText(page, 'italian')).toBeVisible();

	if (onPhone()) await toastButton(page, 'Undo').tap();
	else await undo(page);
	await expect(gridText(page, 'Chez Ancie')).toBeVisible();
	await expect(gridText(page, '1 rue Vieille')).toBeVisible();
	await expect(gridText(page, 'Lille')).toHaveCount(0);

	await press(page.getByRole('main').getByText('New row', { exact: true }));
	const added = await editCell(page, cell(page, 1, 0));
	await added.fill('Chez N');
	await press(outside(page));
	await expect(gridText(page, 'Lille')).toBeVisible();
	await expect(gridText(page, 'Chez Nouveau')).toBeVisible();
	if (onPhone()) await toastButton(page, 'Undo').tap();
	else await undo(page);
	await expect(gridText(page, 'Chez Nouveau')).toHaveCount(0);
	await expect(gridText(page, 'Lille')).toHaveCount(0);
});

test('the row dialog fills from a pick, and its undo stays undone', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seedPlaces(context.request);
	await fakeProvider(page);
	await page.goto(path);

	await press(openRowButtons(page).first());
	const dialog = page.getByRole('dialog');
	const name = dialog.getByRole('combobox', { name: 'Name' });
	const address = dialog.getByRole('combobox', { name: 'Address' });
	await name.fill('Chez Nou');
	await press(outside(page));
	await expect(address).toHaveValue('4 rue Neuve');
	await expect(dialog.getByRole('textbox', { name: 'City' })).toHaveValue('Lille');
	await press(toastButton(page, 'Undo'));
	await expect(address).toHaveValue('1 rue Vieille');
	await press(dialog.getByRole('button', { name: 'Close' }));
	await expect(gridText(page, '1 rue Vieille')).toBeVisible();
	await expect(gridText(page, 'Chez Ancien')).toBeVisible();
	await expect(gridText(page, 'Lille')).toHaveCount(0);
});

test('without an answer there is no list, and the typed name saves', async ({
	page,
	context,
	account
}) => {
	void account;
	const { entry } = await seedPlaces(context.request);
	let asked = 0;
	await page.route('**/api/lookup**', (route) => {
		asked += 1;
		return route.abort('internetdisconnected');
	});
	await page.goto(entry);
	const name = page.getByRole('combobox', { name: 'Name' });
	await name.pressSequentially('Somewhere');
	await expect.poll(() => asked).toBeGreaterThan(0);
	await expect(list(page)).toHaveCount(0);
	await name.press('Enter');
	await press(addButton(page));
	await expect(page.getByRole('status').filter({ hasText: 'Row added' })).toBeVisible();
});

test('the list opens above a box with no room under it', async ({ page, context, account }) => {
	test.skip(!onPhone(), 'a keyboard takes the room on a phone');
	void account;
	// Low enough in the form that the whole list has room above it.
	const { entry } = await seedPlaces(context.request, true, true);
	await fakeProvider(page);
	await page.goto(entry);
	const name = page.getByRole('combobox', { name: 'Name' });
	await expect(name).toBeVisible();
	const at = await name.boundingBox();
	await page.setViewportSize({
		width: 390,
		height: Math.ceil((at?.y ?? 0) + (at?.height ?? 0) + 20)
	});
	await name.pressSequentially('Chez');
	await expect(outside(page)).toBeInViewport({ ratio: 1 });
	await expect
		.poll(async () => {
			const box = await list(page).boundingBox();
			const input = await name.boundingBox();
			return box !== null && input !== null && box.y + box.height <= input.y;
		})
		.toBe(true);
});

test('a late answer too tall for the room below turns the list above', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'a keyboard takes the room on a phone');
	void account;
	const { entry } = await seedPlaces(context.request, true, true);
	await fakeProvider(page);
	let answer = (): void => {};
	const held = new Promise<void>((release) => (answer = release));
	await page.route('**/api/lookup**', async (route) => {
		await held;
		await route.fallback();
	});
	await page.goto(entry);
	const name = page.getByRole('combobox', { name: 'Name' });
	await name.pressSequentially('Chez');
	await expect(page.getByRole('option', { name: 'Chez Ancien' })).toBeVisible();
	const top = async (part: Locator): Promise<number> => (await part.boundingBox())?.y ?? 0;
	// A popover not placed yet, or a font not in yet, measures wrong: the room cut from it then
	// lands short, and the list rightly opens above the box before the late answer.
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
	await expect.poll(async () => (await top(list(page))) - (await top(name))).toBeGreaterThan(0);
	const panel = await list(page).locator('..').boundingBox();
	// Just room for the past names under the box.
	await page.setViewportSize({
		width: 390,
		height: Math.ceil((panel?.y ?? 0) + (panel?.height ?? 0) + 12)
	});
	await expect.poll(async () => (await top(list(page))) - (await top(name))).toBeGreaterThan(0);
	answer();
	await expect(outside(page)).toBeInViewport({ ratio: 1 });
	await expect.poll(async () => (await top(list(page))) - (await top(name))).toBeLessThan(0);
});

test('a field’s settings turn suggestions on, guess the targets and keep a place to search near', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path } = await seedPlaces(context.request, false);
	await fakeProvider(page);
	await page.goto(path);

	await columnMenu(page, 'Name', 'Edit field');
	const settings = page.getByTestId('lookup-settings');
	await pick(settings.getByRole('combobox', { name: 'Suggestions' }), 'Places');
	await expect(settings.getByRole('combobox', { name: 'Address' })).toHaveValue('Address');
	await expect(settings.getByRole('combobox', { name: 'City' })).toHaveValue('City');
	await expect(settings.getByRole('combobox', { name: 'Cuisine' })).toHaveValue('Cuisine');
	await pick(settings.getByRole('combobox', { name: 'Website' }), 'New field');

	const near = settings.getByRole('combobox', { name: 'Near' });
	await near.fill('Montm');
	await press(page.getByRole('option', { name: /^Montmartre/u }));
	await expect(near).toHaveValue('Montmartre');

	await press(page.getByRole('dialog').getByRole('button', { name: 'Close' }));
	await expectColumns(page, ['Website']);
});

const STREET = '33 Rue Neuve';

/** Address suggestions alone: nothing else is answered. */
async function fakeStreets(page: Page): Promise<void> {
	await page.route('**/api/lookup**', (route) => {
		const url = new URL(route.request().url());
		if (url.searchParams.get('provider') !== 'address') return route.fulfill({ status: 400 });
		return route.fulfill({
			json: url.pathname.endsWith('/item')
				? { item: { title: STREET, values: { city: 'Lille' } }, attribution: [] }
				: { items: [{ id: 's1', title: STREET, subtitle: '59000 Lille' }], attribution: [] }
		});
	});
}

const street = (page: Page): Locator => page.getByRole('option', { name: /^33 Rue Neuve/u });

test('a field named as an address suggests streets in the form, the row and the grid', async ({
	page,
	context,
	account
}) => {
	void account;
	const { path, entry } = await seedPlaces(context.request, false);
	await fakeStreets(page);

	await page.goto(entry);
	const typed = page.getByRole('combobox', { name: 'Address' });
	await typed.pressSequentially('33 ru');
	await press(street(page));
	await expect(typed).toHaveValue(STREET);
	await expect(
		page.getByRole('textbox', { name: 'City' }).or(page.getByRole('combobox', { name: 'City' }))
	).toHaveValue('Lille');

	await page.goto(path);
	await press(openRowButtons(page).first());
	const dialog = page.getByRole('dialog');
	const inRow = dialog.getByRole('combobox', { name: 'Address' });
	await inRow.fill('33 ru');
	await press(street(page));
	await expect(dialog.getByRole('textbox', { name: 'City' })).toHaveValue('Lille');
	await press(dialog.getByRole('button', { name: 'Close' }));
	await expect(gridText(page, STREET)).toBeVisible();

	await press(toastButton(page, 'Undo'));
	const target = gridText(page, '1 rue Vieille');
	if (onPhone()) await target.tap();
	else await target.dblclick();
	const inCell = page.getByRole('combobox', { name: 'Address' });
	await inCell.fill('33 ru');
	await expect(street(page)).toBeVisible();
	await inCell.press('ArrowDown');
	await inCell.press('Enter');
	await expect(gridText(page, STREET)).toBeVisible();
	await expect(gridText(page, 'Lille')).toBeVisible();
});

test('a row with an address opens it on Google Maps', async ({ page, context, account }) => {
	void account;
	const { path } = await seedPlaces(context.request, false);
	await context.route('https://www.google.com/**', (route) => route.fulfill({ body: '' }));
	await page.goto(path);
	const where = async (target: Locator): Promise<string> => {
		const opened = page.waitForEvent('popup');
		await press(target);
		const popup = await opened;
		const query = new URL(popup.url()).searchParams.get('query') ?? '';
		await popup.close();
		return query;
	};

	// A long press is this event on a phone.
	if (onPhone()) await gridText(page, 'Chez Ancien').dispatchEvent('contextmenu');
	else await gridText(page, 'Chez Ancien').click({ button: 'right' });
	const role = onPhone() ? 'button' : 'menuitem';
	expect(await where(page.getByRole(role, { name: 'Open in Maps' }))).toBe(
		'Chez Ancien 1 rue Vieille'
	);

	await press(openRowButtons(page).first());
	await press(page.getByRole('dialog').getByRole('button', { name: 'More' }));
	expect(await where(page.getByRole('menuitem', { name: 'Open in Maps' }))).toBe(
		'Chez Ancien 1 rue Vieille'
	);
});

test('turned on for an arrival, address suggestions fill its town and leave the departure’s', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seed(context.request, (ws, commit) => {
		const base = createBase(ws, 'Travel');
		commit(base.changes);
		const trips = createTable(
			ws,
			base.id,
			'Trips',
			['Départ', 'Ville de départ', 'Arrivée', 'Ville d’arrivée'].map((name) => ({
				name,
				type: 'text' as const
			})),
			() => defaultViews(names.en)
		);
		commit(trips.changes);
		const [, from] = trips.fieldIds;
		commit(insertRows(ws, trips.id, [{ [from]: 'Nantes' }]).changes);
		return tablePath(trips.id);
	});
	await fakeStreets(page);
	await page.goto(path);

	await columnMenu(page, 'Arrivée', 'Edit field');
	const settings = page.getByTestId('lookup-settings');
	await pick(settings.getByRole('combobox', { name: 'Suggestions' }), 'Addresses');
	await expect(settings.getByRole('combobox', { name: 'City' })).toHaveValue('Ville d’arrivée');
	await press(page.getByRole('dialog').getByRole('button', { name: 'Close' }));

	await press(
		test.info().project.name === 'phone'
			? page.locator('[data-row]').first().getByRole('button')
			: page.getByRole('button', { name: 'Open row' }).first()
	);
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('combobox', { name: 'Arrivée' }).fill('33 ru');
	await press(street(page));
	await expect(dialog.getByRole('textbox', { name: 'Ville d’arrivée' })).toHaveValue('Lille');
	await expect(dialog.getByRole('textbox', { name: 'Ville de départ' })).toHaveValue('Nantes');
});

/** Two places of Paris: one whose address says so, one whose town was typed beside it. */
function seedTowns(request: APIRequestContext, { form = true } = {}) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Outings');
		commit(base.changes);
		const table = createTable(
			ws,
			base.id,
			'Restaurants',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Address', type: 'text' },
				{ name: 'City', type: 'text' }
			],
			() => defaultViews(names.en).filter((view) => form || view.type !== 'entry')
		);
		commit(table.changes);
		const [name, address, city] = table.fieldIds;
		const places = [
			['Copied', '5 rue Basse, 75001 Paris'],
			['Typed', '7 rue de Paris']
		];
		commit(
			insertRows(
				ws,
				table.id,
				places.map(([at, street]) => ({ [name]: at, [address]: street, [city]: 'Paris' }))
			).changes
		);
		const view = createView(ws, table.id, { name: 'Add', type: 'entry', config: {} });
		if (form) commit(view.changes);
		return {
			path: tablePath(table.id),
			entry: tablePath(table.id, view.id),
			table: table.id,
			name,
			address,
			city
		};
	});
}

for (const surface of ['grid', 'row sheet', 'form'] as const) {
	test(`in the ${surface}, a new address takes the town along only if it held it`, async ({
		page,
		context,
		account
	}) => {
		void account;
		const seeded = await seedTowns(context.request);
		await fakeStreets(page);
		await page.goto(surface === 'form' ? seeded.entry : seeded.path);

		for (const [at, [place, old]] of [
			['Copied', '5 rue Basse, 75001 Paris'],
			['Typed', '7 rue de Paris']
		].entries()) {
			if (surface === 'grid') {
				const held = gridText(page, old!);
				if (onPhone()) await held.tap();
				else await held.dblclick();
			} else if (surface === 'row sheet') {
				// A phone's list opens a row by its line, newest first.
				await press(
					onPhone()
						? page.locator('[data-row]').filter({ hasText: place! }).getByRole('button')
						: page.getByRole('button', { name: 'Open row' }).nth(at)
				);
			} else {
				await press(page.getByRole('button', { name: new RegExp(place!, 'u') }));
			}
			await page.getByRole('combobox', { name: 'Address' }).fill('33 ru');
			const answered = page.waitForResponse((response) => response.url().includes('/lookup/item'));
			await press(page.getByRole('option', { name: /^33 Rue Neuve.*59000/u }));
			await (await answered).finished();
			if (surface !== 'grid') {
				await expect(
					page
						.getByRole('textbox', { name: 'City' })
						.or(page.getByRole('combobox', { name: 'City' }))
						.first()
				).toHaveValue(place === 'Copied' ? 'Lille' : 'Paris');
			}
			// A phone's list has no cell to type in: its text opens the row's sheet.
			if (surface === 'row sheet' || (surface === 'grid' && onPhone())) {
				await press(page.getByRole('dialog').getByRole('button', { name: 'Close' }));
			}
			if (surface === 'form') await press(page.getByRole('button', { name: 'Done' }).first());
		}

		const towns = async () => {
			const response = await context.request.post('/api/sync', {
				data: { watermark: 0, push: [] }
			});
			const { records } = (await response.json()) as { records: Rec[] };
			return records
				.filter((rec) => rec.kind === 'row' && rec.parent === seeded.table)
				.map(
					(rec) =>
						`${rec.data[seeded.name]}: ${rec.data[seeded.address]} / ${rec.data[seeded.city]}`
				)
				.sort();
		};
		await expect.poll(towns).toEqual([`Copied: ${STREET} / Lille`, `Typed: ${STREET} / Paris`]);
	});
}

/** Two streets in two towns, neither address saying its own. */
async function fakeTwoStreets(page: Page): Promise<void> {
	const towns = [
		{ id: 's1', title: STREET, city: 'Lille' },
		{ id: 's2', title: '8 Rue Haute', city: 'Nantes' }
	];
	await page.route('**/api/lookup**', (route) => {
		const url = new URL(route.request().url());
		const id = url.searchParams.get('id');
		const picked = towns.find((town) => town.id === id);
		return route.fulfill({
			json: url.pathname.endsWith('/item')
				? { item: { title: picked!.title, values: { city: picked!.city } }, attribution: [] }
				: { items: towns.map(({ id, title }) => ({ id, title })), attribution: [] }
		});
	});
}

for (const surface of ['new row sheet', 'form', 'correction'] as const) {
	test(`in the ${surface}, a second picked address takes the first one’s town with it`, async ({
		page,
		context,
		account
	}) => {
		void account;
		// A phone adds through the form when there is one: its new row sheet is a formless table's.
		const form = !(surface === 'new row sheet' && onPhone());
		const seeded = await seedTowns(context.request, { form });
		await fakeTwoStreets(page);
		await page.goto(surface === 'new row sheet' ? seeded.path : seeded.entry);
		if (surface === 'new row sheet') {
			await press(newRowButton(page));
		}
		if (surface === 'correction') await press(page.getByRole('button', { name: /Copied/u }));

		for (const [at, town] of [
			[/^33 Rue Neuve/u, 'Lille'],
			[/^8 Rue Haute/u, 'Nantes']
		] as const) {
			await page.getByRole('combobox', { name: 'Address' }).fill('rue');
			await press(page.getByRole('option', { name: at }));
			await expect(
				page
					.getByRole('textbox', { name: 'City' })
					.or(page.getByRole('combobox', { name: 'City' }))
					.first()
			).toHaveValue(town);
		}
	});
}
