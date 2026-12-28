import type { Locator, Page } from '@playwright/test';

import { expect, seedLifts, test } from './harness.ts';

/** What moves from here on, as `role property` of each transition that starts. */
async function watch(page: Page): Promise<() => Promise<string[]>> {
	await page.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { moved: string[] }).moved = seen;
		document.addEventListener('transitionrun', (event) => {
			const role = (event.target as HTMLElement).getAttribute('role');
			if (role !== null && ['opacity', 'transform', 'translate'].includes(event.propertyName)) {
				seen.push(`${role} ${event.propertyName}`);
			}
		});
	});
	return () =>
		page.evaluate(() =>
			(window as unknown as { moved: string[] }).moved
				.splice(0)
				.toSorted((a, b) => (a < b ? -1 : 1))
		);
}

type Held = { held: Animation[] };

/** Every movement from here on waits where it starts, to be stepped through. */
async function hold(page: Page): Promise<void> {
	await page.evaluate(() => {
		const held: Animation[] = [];
		(window as unknown as Held).held = held;
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (...args) {
			const animation = animate.apply(this, args);
			animation.pause();
			held.push(animation);
			return animation;
		};
	});
}

const moving = (page: Page): Promise<number> =>
	page.evaluate(() => (window as unknown as Held).held.splice(0).length);

const step = (page: Page, to: number | 'end'): Promise<void> =>
	page.evaluate((to) => {
		for (const animation of (window as unknown as Held).held) {
			if (to === 'end') animation.finish();
			else animation.currentTime = to;
		}
	}, to);

async function middle(of: Locator): Promise<number> {
	const box = await of.boundingBox();
	return box!.y + box!.height / 2;
}

const LAYERS = [
	{ section: 'menu', role: 'menu' },
	{ section: 'dialog', role: 'dialog' },
	{ section: 'drawer', role: 'dialog' },
	{ section: 'popover', role: 'dialog' },
	{ section: 'select', role: 'listbox' }
] as const;

async function openLayer(page: Page, section: string): Promise<void> {
	await page.locator(`section#${section}`).locator('button, input').first().click();
}

test.describe('with motion', () => {
	test.use({ contextOptions: { reducedMotion: 'no-preference' } });

	test('each layer closes with the motion it opened with', async ({ page }) => {
		await page.goto('/dev/ui');
		await expect(
			page.locator('#grid').getByRole('gridcell').or(page.locator('#grid [data-row]')).first()
		).toBeVisible();
		const moved = await watch(page);
		for (const { section, role } of LAYERS) {
			const layer = page.getByRole(role);
			await openLayer(page, section);
			await expect(layer).toBeVisible();
			await expect(layer).toHaveCSS('transform', /none|matrix\(1, 0, 0, 1, 0, 0\)/u);
			const opening = await moved();
			await page.keyboard.press('Escape');
			await expect(layer).toHaveCount(0);
			const closing = await moved();
			expect(
				opening.filter((move) => move.startsWith(role)),
				section
			).not.toEqual([]);
			expect(
				closing.filter((move) => move.startsWith(role)),
				section
			).toEqual(opening.filter((move) => move.startsWith(role)));
		}
	});

	test('a table opens out of its line on the home and goes back into it', async ({
		page,
		context,
		account
	}) => {
		void account;
		await seedLifts(context.request);
		await page.goto('/app');
		const line = page.locator('[data-home-row]').filter({ hasText: 'Lifts' });
		const title = page.locator('h1').filter({ hasText: 'Lifts' });
		const at = await middle(line.getByText('Lifts', { exact: true }));
		await hold(page);

		await line.click();
		await expect.poll(async () => Math.abs((await middle(title)) - at)).toBeLessThan(2);
		await step(page, 'end');
		await expect(line).toHaveCount(0);
		const up = await middle(title);
		expect(up).toBeLessThan(at - 20);
		await moving(page);

		// Turned round on the way, it leaves from where it was.
		await page.goBack();
		await expect(line).toHaveCount(1);
		await step(page, 170);
		const halfway = await middle(title);
		expect(halfway).toBeGreaterThan(up + 2);
		expect(halfway).toBeLessThan(at - 2);
		await moving(page);
		await line.click();
		await expect(line).toHaveCount(0);
		expect(Math.abs((await middle(title)) - halfway)).toBeLessThan(2);
		await step(page, 'end');
		await moving(page);

		await page.goBack();
		await expect(line).toHaveCount(1);
		expect(Math.abs((await middle(title)) - up)).toBeLessThan(2);
		await step(page, 'end');
		await expect(title).toHaveCount(0);
		await expect(line).toBeInViewport();
	});

	test('the assistant slides in as it slides out', async ({ page, context, account }) => {
		void account;
		await page.goto(await seedLifts(context.request));
		const ask = page.getByRole('button', { name: 'Ask', exact: true });
		await expect(ask).toBeVisible();
		await page.evaluate(() => {
			const seen: string[] = [];
			(window as unknown as { slid: string[] }).slid = seen;
			document.addEventListener('transitionrun', (event) => {
				if (
					event.propertyName === 'translate' &&
					(event.target as HTMLElement).querySelector('#ask-input') !== null
				) {
					seen.push('translate');
				}
			});
		});
		const slides = (): Promise<number> =>
			page.evaluate(() => (window as unknown as { slid: string[] }).slid.length);
		await ask.click();
		await expect.poll(slides).toBe(1);
		await page.locator('#ask-input').press('Escape');
		await expect.poll(slides).toBe(2);
		await expect(page.locator('#ask-input')).toBeHidden();
	});
});

test('under reduced motion a table opens from the home at once', async ({
	page,
	context,
	account
}) => {
	void account;
	await seedLifts(context.request);
	await page.goto('/app');
	const line = page.locator('[data-home-row]').filter({ hasText: 'Lifts' });
	await hold(page);
	await line.click();
	await expect(line).toHaveCount(0);
	expect(await moving(page)).toBe(0);
});

test('under reduced motion nothing moves', async ({ page }) => {
	await page.goto('/dev/ui');
	await expect(
		page.locator('#grid').getByRole('gridcell').or(page.locator('#grid [data-row]')).first()
	).toBeVisible();
	const moved = await watch(page);
	for (const { section, role } of LAYERS) {
		await openLayer(page, section);
		await expect(page.getByRole(role)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole(role)).toHaveCount(0);
	}
	expect(await moved()).toEqual([]);
});
