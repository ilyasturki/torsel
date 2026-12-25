import type { Page } from '@playwright/test';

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
