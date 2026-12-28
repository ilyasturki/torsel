import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';

import { createBase, createTable, defaultViews, insertRows } from '../../src/lib/core/actions.ts';
import { DELETED, type Rec } from '../../src/lib/core/model.ts';
import {
	tableMenu,
	expect,
	newRowButton,
	openRowButtons,
	seed,
	seedLifts,
	tablePath,
	test,
	toastButton
} from './harness.ts';

function seedScores(request: APIRequestContext) {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Games');
		commit(base.changes);
		const scores = createTable(
			ws,
			base.id,
			'Scores',
			[
				{ name: 'Name', type: 'text' },
				{ name: 'Won', type: 'number' },
				{ name: 'Lost', type: 'number' }
			],
			() => defaultViews(names.en).filter((view) => view.type !== 'entry')
		);
		commit(scores.changes);
		const [name, won, lost] = scores.fieldIds;
		commit(
			insertRows(ws, scores.id, [
				{ [name]: 'Chess', [won]: 3, [lost]: 1 },
				{ [name]: 'Cards', [won]: 5, [lost]: 2 }
			]).changes
		);
		return tablePath(scores.id);
	});
}

/** The names of the rows the server holds. */
async function kept(context: BrowserContext): Promise<string[]> {
	const response = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await response.json()) as { records: Rec[] };
	return records
		.filter((rec) => rec.kind === 'row' && !rec.data[DELETED])
		.flatMap((rec) => Object.values(rec.data).filter((value) => typeof value === 'string'));
}

const onlyPhone = () =>
	test.skip(test.info().project.name !== 'phone', 'a finger is the phone’s way');

/** One finger from a point, `ms` long on the page's own clock. */
async function drag(page: Page, from: Locator, dx: number, dy: number, ms: number) {
	const box = await from.boundingBox();
	if (box === null) throw new Error('nothing to drag');
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const touch = await page.context().newCDPSession(page);
	const began = Date.now() / 1000 - ms / 1000;
	const steps = 8;
	await touch.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x, y }],
		timestamp: began
	});
	for (let step = 1; step <= steps; step++) {
		await touch.send('Input.dispatchTouchEvent', {
			type: 'touchMove',
			touchPoints: [{ x: x + (dx * step) / steps, y: y + (dy * step) / steps }],
			timestamp: began + (ms * step) / steps / 1000
		});
	}
	await touch.send('Input.dispatchTouchEvent', {
		type: 'touchEnd',
		touchPoints: [],
		timestamp: began + ms / 1000
	});
	await touch.detach();
}

async function openRow(page: Page, name: string): Promise<Locator> {
	await page.locator('[data-row]').filter({ hasText: name }).getByRole('button').click();
	const sheet = page.getByRole('dialog');
	await expect(sheet.getByRole('textbox', { name: 'Won' })).toBeInViewport();
	return sheet;
}

test('a sheet follows a finger pulled down and closes past its threshold or on a flick', async ({
	page,
	context,
	account
}) => {
	onlyPhone();
	void account;
	await page.goto(await seedScores(context.request));

	let sheet = await openRow(page, 'Chess');
	const label = () => sheet.getByRole('button', { name: 'Options for Lost' });
	await drag(page, label(), 0, 80, 1000);
	await expect(sheet).toHaveCSS('transform', 'none');
	await expect(sheet).toBeVisible();

	await drag(page, label(), 0, 300, 1500);
	await expect(sheet).toHaveCount(0);

	sheet = await openRow(page, 'Chess');
	await drag(page, label(), 0, 100, 80);
	await expect(sheet).toHaveCount(0);
});

test('pulling a sheet again while it asks about typed text throws nothing away', async ({
	page,
	context,
	account
}) => {
	onlyPhone();
	void account;
	await page.goto(await seedScores(context.request));
	await tableMenu(page, 'Move to…');
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name: 'New space' }).click();
	const name = sheet.getByRole('textbox').first();
	await name.fill('Half typed');
	const title = sheet.getByRole('heading').first();
	const question = sheet.getByText('Discard your changes?');

	await drag(page, title, 0, 300, 1500);
	await expect(question).toBeVisible();
	await drag(page, title, 0, 300, 1500);
	await expect(question).toBeVisible();

	await sheet.getByRole('button', { name: 'Keep editing' }).click();
	await expect(name).toHaveValue('Half typed');
});

test('a finger in a scrolled sheet scrolls it and leaves it open', async ({
	page,
	context,
	account
}) => {
	onlyPhone();
	void account;
	await page.goto(await seedScores(context.request));
	await page.setViewportSize({ width: 390, height: 260 });
	const sheet = await openRow(page, 'Chess');
	const label = sheet.getByRole('button', { name: 'Options for Lost' });
	const scrolled = () =>
		label.evaluate((node) => {
			for (let box = node.parentElement; box; box = box.parentElement) {
				if (box.scrollHeight > box.clientHeight && box.scrollTop > 0) return box.scrollTop;
			}
			return 0;
		});
	await label.evaluate((node) => node.scrollIntoView({ block: 'start' }));
	const before = await scrolled();
	expect(before).toBeGreaterThan(0);

	await drag(page, label, 0, 90, 80);
	await expect.poll(scrolled).toBeLessThan(before);
	await expect(sheet).toBeVisible();
});

test('a row swiped away is deleted on the server, and undo brings it back', async ({
	page,
	context,
	account
}) => {
	onlyPhone();
	void account;
	await page.goto(await seedScores(context.request));
	const rows = page.locator('[data-row]');
	await expect(rows).toHaveCount(2);
	const chess = rows.filter({ hasText: 'Chess' });

	await drag(page, chess, -60, 0, 600);
	await expect(chess).not.toHaveAttribute('data-swiped');
	await expect(rows).toHaveCount(2);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await drag(page, chess, -220, 0, 600);
	await expect(chess).toHaveCount(0);
	await expect.poll(() => kept(context)).toEqual(['Cards']);

	await toastButton(page, 'Undo').click();
	await expect(rows).toHaveCount(2);
});

test('a tap on a number selects it, so typing replaces it', async ({ page, context, account }) => {
	onlyPhone();
	void account;
	await page.goto(await seedScores(context.request));
	await newRowButton(page).click();
	const sheet = page.getByRole('dialog');
	const box = (name: string) => sheet.getByRole('textbox', { name });

	await box('Name').fill('Darts');
	await box('Won').fill('4');
	await box('Lost').fill('2');
	await box('Lost').press('Enter');
	await expect(sheet).toHaveCount(0);

	await openRow(page, 'Darts');
	await box('Won').click();
	await expect
		.poll(() =>
			box('Won').evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!)
		)
		.toBe(1);
	await page.keyboard.type('9');
	await expect(box('Won')).toHaveValue('9');
});

test('a tap right after a sheet closes is taken', async ({ page, context, account }) => {
	void account;
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.goto(await seedLifts(context.request, { form: false }));
	const open = openRowButtons(page);
	await open.click();
	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();

	const slowed = await context.newCDPSession(page);
	await slowed.send('Animation.enable');
	// The closing move then outlasts the test's next step.
	await slowed.send('Animation.setPlaybackRate', { playbackRate: 0.02 });
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-ending-style]').first()).toBeAttached();
	const at = await open.boundingBox();
	await page.mouse.click(at!.x + at!.width / 2, at!.y + at!.height / 2);
	await expect(page.locator('[role=dialog][data-state=open]')).toHaveCount(1);
});
