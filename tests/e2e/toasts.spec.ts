import names from '../../src/lib/i18n/names.ts';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { cell, columnMenu, expect, gridOnly, seed, tablePath, test } from './harness.ts';

/** Lifts with a line of totals under its rows, and a name that can crowd a narrow header. */
function seedSummed(request: APIRequestContext, name = 'Lifts'): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const lifts = createTable(ws, base.id, name, TYPES, () =>
			defaultViews(names.en).filter((view) => view.type !== 'entry')
		);
		commit(lifts.changes);
		const [exercise, kg] = lifts.fieldIds;
		commit(insertRows(ws, lifts.id, [{ [exercise]: 'Squat', [kg]: 100 }]).changes);
		commit(updateRecord(ws, lifts.viewIds[0], { config: { totals: { [kg]: 'sum' } } }));
		return tablePath(lifts.id);
	});
}

const TYPES = [
	{ name: 'Exercise', type: 'text' as const },
	{ name: 'Kg', type: 'number' as const }
];

const onPhone = (): boolean => test.info().project.name === 'phone';

const toast = (page: Page): Locator => page.getByRole('status');

/** A toast that changes no row. */
async function say(page: Page): Promise<void> {
	await page.keyboard.press('Control+Shift+z');
	await expect(toast(page)).toHaveText('Nothing to redo');
}

/** A finger laid on the toast; it moves and lifts when told. */
async function finger(page: Page) {
	const box = (await toast(page).boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const touch = await page.context().newCDPSession(page);
	const began = Date.now() / 1000;
	await touch.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x, y }],
		timestamp: began
	});
	return {
		async move(dx: number, dy: number, ms: number) {
			for (let step = 1; step <= 6; step++) {
				await touch.send('Input.dispatchTouchEvent', {
					type: 'touchMove',
					touchPoints: [{ x: x + (dx * step) / 6, y: y + (dy * step) / 6 }],
					timestamp: began + (ms * step) / 6000
				});
			}
		},
		async lift(ms = 0) {
			await touch.send('Input.dispatchTouchEvent', {
				type: 'touchEnd',
				touchPoints: [],
				timestamp: began + ms / 1000
			});
			await touch.detach();
		}
	};
}

/** Runs the page's timers no further than they are told to. */
async function stopClock(page: Page, path: string): Promise<void> {
	await page.clock.install();
	await page.goto(path);
	await expect(cell(page, 'Squat')).toBeVisible();
	await page.clock.pauseAt(Date.now() + 1000);
}

test('on a phone a toast sits above the bottom line, and a finger throws it left, right or down', async ({
	page,
	context,
	account
}) => {
	test.skip(!onPhone(), 'a finger is the phone’s way');
	void account;
	// The page's own clock runs: a stopped one stamps every touch alike.
	await page.goto(await seedSummed(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	await say(page);
	const total = page.getByRole('button', { name: /^Sum/u });
	await expect
		.poll(async () => {
			const over = (await toast(page).boundingBox())!;
			return (await total.boundingBox())!.y - over.y - over.height;
		})
		.toBeGreaterThanOrEqual(0);
	const home = (await toast(page).boundingBox())!;
	expect(home.y, 'never at the top').toBeGreaterThan(page.viewportSize()!.height / 2);

	// A short drag, and one upwards, leave it where it was.
	for (const [dx, dy] of [
		[40, 0],
		[0, -200]
	]) {
		const held = await finger(page);
		await held.move(dx, dy, 600);
		await held.lift(600);
		await toast(page).evaluate((node) =>
			Promise.all(node.getAnimations().map((animation) => animation.finished))
		);
		expect(await toast(page).boundingBox()).toEqual(home);
	}

	for (const [dx, dy] of [
		[-200, 0],
		[200, 0],
		[0, 130]
	]) {
		await say(page);
		const held = await finger(page);
		await held.move(dx, dy, 300);
		await held.lift(300);
		// Lifting the finger grants 5 s more: gone before that, it was thrown.
		await expect(toast(page), `thrown by ${dx},${dy}`).toHaveCount(0, { timeout: 2000 });
	}
});

test('a toast goes after 5 s, and waits while a pointer or a finger rests on it', async ({
	page,
	context,
	account
}) => {
	void account;
	await stopClock(page, await seedSummed(context.request));

	await say(page);
	await page.clock.runFor(4900);
	await expect(toast(page)).toBeVisible();
	await page.clock.runFor(200);
	await expect(toast(page)).toHaveCount(0);

	await say(page);
	let release: () => Promise<void>;
	if (onPhone()) {
		const held = await finger(page);
		release = () => held.lift();
	} else {
		await toast(page).hover();
		release = () => page.mouse.move(0, 700);
	}
	await page.clock.runFor(20_000);
	await expect(toast(page)).toBeVisible();
	await release();
	await page.clock.runFor(4900);
	await expect(toast(page)).toBeVisible();
	await page.clock.runFor(200);
	await expect(toast(page)).toHaveCount(0);
});

test('on a computer a toast sits in the header over no row, or just under it when it has no room', async ({
	page,
	context,
	account
}) => {
	gridOnly();
	void account;
	const path = await seedSummed(context.request, 'Lifts of the whole winter, morning sessions');
	await stopClock(page, path);
	const header = page.getByRole('banner');
	const more = header.getByRole('button', { name: 'More' });

	await say(page);
	await expect
		.poll(async () => {
			const bar = (await header.boundingBox())!;
			const over = (await toast(page).boundingBox())!;
			const next = (await more.boundingBox())!;
			return over.y + over.height <= bar.y + bar.height && over.x + over.width <= next.x;
		})
		.toBe(true);

	await page.setViewportSize({ width: 660, height: 700 });
	await expect
		.poll(async () => {
			const bar = (await header.boundingBox())!;
			const over = (await toast(page).boundingBox())!;
			return [over.y >= bar.y + bar.height, Math.round(660 - over.x - over.width)];
		})
		.toEqual([true, 16]);
});

/** Whether the line that holds `name` is playing the light of a new row. */
const lit = (page: Page, name: string): Promise<boolean> =>
	page
		.getByRole(onPhone() ? 'main' : 'row')
		.locator(onPhone() ? '[data-row]' : 'xpath=.')
		.filter({ hasText: name })
		.evaluate((node) =>
			node
				.getAnimations({ subtree: true })
				.some((animation) => (animation as CSSAnimation).animationName === 'lit')
		);

test('a row added by hand lights up, with no toast', async ({ page, context, account }) => {
	void account;
	await page.goto(await seedSummed(context.request));
	await expect(cell(page, 'Squat')).toBeVisible();

	if (onPhone()) {
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		const sheet = page.getByRole('dialog', { name: 'New row' });
		await sheet.getByRole('textbox', { name: 'Exercise' }).fill('Bench');
		await sheet.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(sheet).toHaveCount(0);
	} else {
		await page.getByRole('grid').getByRole('button').filter({ hasText: 'New row' }).click();
		await page.keyboard.press('Enter');
		await page.getByRole('gridcell').getByRole('textbox').fill('Bench');
		await page.keyboard.press('Enter');
	}

	await expect.poll(() => lit(page, 'Bench')).toBe(true);
	// Counted once: waiting for none would sit out a toast's whole life.
	expect(await toast(page).count()).toBe(0);
});

test('a sort says nothing: the table shows it', async ({ page, context, account }) => {
	gridOnly();
	void account;
	await page.goto(await seedSummed(context.request));

	await columnMenu(page, 'Kg', 'Sort descending');

	await expect(page.getByRole('columnheader', { name: 'Kg' })).toHaveAttribute(
		'aria-sort',
		'descending'
	);
	expect(await toast(page).count()).toBe(0);
});
