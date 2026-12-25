import type { Page } from '@playwright/test';

import { expect, nameTable, switchView, test } from './harness.ts';

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

const picture = (page: Page) =>
	page
		.getByRole('img', { name: /^Five handwritten lists/u })
		.evaluate((image: HTMLImageElement) => image.decode().then(() => image.currentSrc));

test('says what it is over the handwritten lists and loads no SQLite on the way', async ({
	page,
	isMobile
}) => {
	const wasm: string[] = [];
	page.on('request', (request) => {
		if (request.url().endsWith('.wasm')) wasm.push(request.url());
	});
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(
		'One place for everything you keep track of'
	);
	await expect(page.getByRole('link', { name: 'Start your first table' }).first()).toBeInViewport();
	expect(await picture(page)).toContain(isMobile ? 'fridge-en-phone-day' : 'fridge-en-desktop-day');
	for (const title of [
		'Ask your list anything',
		'Log it in one tap',
		'Watch a goal get closer',
		'No signal? It still works',
		'Keep a list with someone',
		'Claude and other AIs can write it down too',
		'What will you keep first?'
	]) {
		const heading = region(page, title).getByRole('heading', { name: title, level: 2 });
		await heading.scrollIntoViewIfNeeded();
		await expect(heading).toBeInViewport();
	}
	const widths = await page.evaluate(() => [
		document.documentElement.scrollWidth,
		document.documentElement.clientWidth
	]);
	expect(widths[0]).toBe(widths[1]);
	expect(wasm).toEqual([]);
});

test('shows each list as it was written by hand, in the page’s language', async ({ page }) => {
	for (const [path, names, locale] of [
		[
			'/',
			[
				'The spending list, written by hand',
				'The list of runs, written by hand',
				'Weight, drawn by hand on squared paper',
				'The books to read, written by hand'
			],
			'en'
		],
		[
			'/fr',
			[
				'La liste des dépenses, écrite à la main',
				'La liste des courses à pied, écrite à la main',
				'Le poids, tracé à la main sur du papier quadrillé',
				'Les livres à lire, écrits à la main'
			],
			'fr'
		]
	] as const) {
		await page.goto(path);
		for (const name of names) {
			const sheet = page.getByRole('img', { name });
			await sheet.scrollIntoViewIfNeeded();
			await expect(sheet).toHaveAttribute('src', new RegExp(`-${locale}[.]`, 'u'));
			await expect
				.poll(() => sheet.evaluate((image: HTMLImageElement) => image.naturalWidth))
				.toBeGreaterThan(0);
		}
	}
});

test('keeps the magnet under the button on a short, wide window', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a phone held upright gets the tall picture');
	for (const [width, height] of [
		[844, 390],
		[667, 375],
		[1366, 650]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto('/');
		const fridge = page.getByRole('img', { name: /^Five handwritten lists/u });
		const button = page.getByRole('link', { name: 'Start your first table' }).first();
		// The magnet's top is half way down the picture's 16:9 first screen.
		const magnet = await fridge.evaluate((image) => {
			const box = image.getBoundingClientRect();
			return box.top + scrollY + (box.width * 9) / 16 / 2;
		});
		const box = (await button.boundingBox())!;
		expect(box.y + box.height).toBeLessThan(magnet);
	}
});

test('keeps the first screen to the mark, and brings the header once past it', async ({ page }) => {
	await page.goto('/');
	const header = page.getByRole('banner');
	await expect(page.getByRole('link', { name: 'Torsel home' })).toBeInViewport();
	await expect(header).toBeHidden();
	await expect(async () => {
		await page.evaluate(() => scrollTo(0, innerHeight * 2));
		await expect(header).toBeVisible({ timeout: 500 });
	}).toPass();
	await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/app/login');
	await page.evaluate(() => scrollTo(0, 0));
	await expect(header).toBeHidden();
});

test.describe('at night', () => {
	test.use({ colorScheme: 'dark' });

	test('shows the fridge under the lamp', async ({ page, isMobile }) => {
		await page.goto('/');
		expect(await picture(page)).toContain(
			isMobile ? 'fridge-en-phone-night' : 'fridge-en-desktop-night'
		);
	});
});

test('a question about the written list is answered from its rows', async ({ page }) => {
	await page.goto('/');
	const ask = region(page, 'Ask your list anything');
	await expect(ask.getByText('45.30', { exact: true })).toBeVisible();
	await expect(async () => {
		await ask.getByRole('button', { name: 'What did it all come to?' }).click();
		await expect(ask.getByText('108.55', { exact: true })).toBeVisible({ timeout: 500 });
	}).toPass();
	await ask.getByRole('button', { name: 'What was the biggest?' }).click();
	await expect(ask.getByText('groceries 42.10', { exact: true })).toBeVisible();
	await expect(ask.getByRole('button', { name: 'What was the biggest?' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});

test('a run is logged in one tap, at the distance chosen', async ({ page, isMobile }) => {
	await page.goto('/');
	const log = region(page, 'Log it in one tap');
	const today = log.getByRole('listitem').filter({ hasText: 'Today' });
	const press = (name: string) => {
		const button = log.getByRole('button', { name, exact: true });
		return isMobile ? button.tap() : button.click();
	};
	await expect(async () => {
		await press('Add');
		await expect(today.first()).toContainText('5.0 km', { timeout: 500 });
	}).toPass();
	await press('Distance plus');
	await press('Add');
	await expect(today.first()).toContainText('5.5 km');

	await log.getByRole('button', { name: 'Distance minus' }).focus();
	await page.keyboard.press('Tab');
	const field = log.getByRole('textbox', { name: 'Distance' });
	await expect(field).toBeFocused();
	await expect(field).toHaveCSS('outline-style', 'none');
});

test('the goal chart covers the period asked for', async ({ page }) => {
	await page.goto('/');
	const goal = region(page, 'Watch a goal get closer');
	await expect(goal.getByRole('img', { name: 'From 77.2 kg to 73.1 kg' })).toBeVisible();
	await expect(goal.getByText('1.1 kg left')).toBeVisible();
	await expect(goal.getByText('Sep 20', { exact: true })).toBeVisible();
	await expect(async () => {
		await goal.getByRole('button', { name: '1 year' }).click();
		await expect(goal.getByRole('img', { name: 'From 82.4 kg to 73.1 kg' })).toBeVisible({
			timeout: 500
		});
	}).toPass();
	await expect(goal.getByText('Sep 20', { exact: true })).toBeHidden();
	await expect(goal.getByText('Dec 21, 2025', { exact: true })).toBeVisible();
	await expect(goal.getByText('Dec 20, 2026', { exact: true })).toBeVisible();
});

test('what the phone adds in airplane mode reaches the computer afterwards', async ({ page }) => {
	await page.goto('/');
	const offline = region(page, 'No signal? It still works');
	const phone = offline.getByRole('figure', { name: 'Your phone' });
	const computer = offline.getByRole('figure', { name: 'Your computer' });
	const airplane = offline.getByRole('switch', { name: 'Airplane mode' });
	const coffees = (side: typeof phone, role: 'listitem' | 'row') =>
		side.getByRole(role).filter({ hasText: 'coffee' });
	await expect(airplane).toBeChecked();
	await expect(phone.getByRole('status')).toHaveText('Offline, 1 to send');
	const add = phone.getByRole('button', { name: 'Add a coffee' });
	await expect(async () => {
		await add.click();
		await expect(phone.getByRole('status')).not.toHaveText('Offline, 1 to send', {
			timeout: 500
		});
	}).toPass();
	for (let i = 0; i < 6; i += 1) await add.click();
	await expect(add).toBeEnabled();
	await expect(coffees(phone, 'listitem').last()).toBeInViewport({ ratio: 1 });
	const top = await airplane.boundingBox();
	const bottom = await computer.boundingBox();
	const header = 68;
	expect(bottom!.y + bottom!.height - top!.y).toBeLessThanOrEqual(
		page.viewportSize()!.height - header
	);
	await expect(coffees(computer, 'row')).toHaveCount(0);
	const device = async () => (await coffees(phone, 'listitem').first().boundingBox())!.width;
	const width = await device();
	await airplane.click();
	await expect(phone.getByRole('status')).toHaveCount(0);
	expect(await device()).toBe(width);
	await expect(coffees(computer, 'row')).toHaveCount(6);
	await expect(offline.getByRole('link', { name: 'Get the Android app' })).toHaveAttribute(
		'href',
		/\/releases\/latest$/u
	);
});

test('an invitation to a list is accepted, or declined and taken back', async ({ page }) => {
	await page.goto('/');
	const share = region(page, 'Keep a list with someone');
	await expect(async () => {
		await share.getByRole('button', { name: 'Decline' }).click();
		await expect(share.getByRole('button', { name: 'Undo' })).toBeVisible({ timeout: 500 });
	}).toPass();
	await expect(share.getByRole('button', { name: 'Undo' })).toBeFocused();
	await share.getByRole('button', { name: 'Undo' }).click();
	await expect(share.getByRole('button', { name: 'Accept' })).toBeFocused();
	await share.getByRole('button', { name: 'Accept' }).click();
	await expect(share.getByRole('button', { name: 'Show the invitation again' })).toBeFocused();
	await expect(share.getByRole('table')).toContainText('Shared by Lea');
	await expect(share.getByRole('row').filter({ hasText: 'Dune' })).toContainText('Read');
	await expect(share.getByRole('row').filter({ hasText: 'Emma' })).not.toContainText('Read');
	await share.getByRole('button', { name: 'Show the invitation again' }).click();
	await expect(share.getByRole('button', { name: 'Accept' })).toBeVisible();
});

test('both calls to action reach a working app with no account', async ({ page }) => {
	await page.goto('/');
	await expect(
		page.getByRole('main').getByRole('link', { name: 'Start your first table' })
	).toHaveCount(2);
	await page.getByRole('main').getByRole('link', { name: 'Start your first table' }).last().click();
	await expect(page).toHaveURL(/\/app$/u);
	await page.getByRole('button', { name: 'New table' }).first().click();
	await nameTable(page);
});

test.describe('with its worker', () => {
	test.use({ serviceWorkers: 'allow' });

	test('what the page says about going offline holds', async ({ page, context }) => {
		test.skip(process.env.TORSEL_TEST_DEV === '1', 'the worker is only registered in a build');
		await page.goto('/app');
		await page.getByRole('button', { name: 'New table' }).first().click();
		await nameTable(page);
		await switchView(page, 'Entry');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

		await context.setOffline(true);
		await page.getByRole('combobox', { name: 'Name' }).fill('Added offline');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('status')).toContainText('Row added');

		await page.reload();
		await expect(page.getByRole('listitem').filter({ hasText: 'Added offline' })).toBeVisible();
	});
});

test('links privacy and terms from the foot of the page', async ({ page }) => {
	await page.goto('/');
	const footer = page.getByRole('contentinfo');
	await footer.getByRole('link', { name: 'Terms' }).click();
	await expect(page.getByRole('heading', { name: 'Terms', level: 1 })).toBeVisible();
	await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
	await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
});

test('swaps the header for a signed-in visitor', async ({ page, account }) => {
	void account;
	await page.goto('/');
	const header = page.getByRole('banner');
	await expect(async () => {
		await page.evaluate(() => scrollTo(0, innerHeight * 2));
		await expect(header.getByRole('link', { name: 'Open Torsel' })).toBeVisible({ timeout: 500 });
	}).toPass();
	await expect(header.getByRole('link', { name: 'Sign in' })).toBeHidden();
});

test.describe('with reduced motion', () => {
	test.use({ contextOptions: { reducedMotion: 'reduce' } });

	test('the fridge is lit from the first frame', async ({ page }) => {
		await page.goto('/');
		const lit = page.getByRole('img', { name: /^Five handwritten lists/u });
		await expect(lit).toHaveCSS('animation-name', 'none');
		await expect(lit).toHaveCSS('opacity', '1');
	});
});
