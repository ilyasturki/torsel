import type { Page } from '@playwright/test';

import { expect, nameTable, switchView, test } from './harness.ts';

const HOMES = [
	{
		path: '/',
		headline: 'The app you’re missing, in one sentence.',
		tryIt: 'Try now',
		asks: [
			'my budget this month, and what’s left',
			'my habits, to tick every day',
			'my workouts, with my records',
			'my job search, and who to chase'
		],
		titles: [
			'Torsel adds up what’s left to pay.',
			'Tell Claude, it’s in Torsel.',
			'Noted, and back in your pocket.',
			'Yours is missing.'
		]
	},
	{
		path: '/fr',
		headline: 'L’app qui te manque, en une phrase.',
		tryIt: 'Essayer maintenant',
		asks: [
			'mon budget du mois, et ce qu’il me reste',
			'mes habitudes, à cocher chaque jour',
			'mes séances, avec mes records',
			'mes candidatures, et qui relancer'
		],
		titles: [
			'Torsel compte ce qu’il reste à payer.',
			'Dis-le à Claude, c’est dans Torsel.',
			'Noté, et retour dans la poche.',
			'Il manque la tienne.'
		]
	}
] as const;

/** How far the running sentence is in its turn; -1 before the loop starts. */
const beatTime = (page: Page): Promise<number> =>
	page.evaluate(() => {
		const beat = document
			.getAnimations()
			.find((run) => (run.effect as KeyframeEffect).target?.matches('.landing-ask'));
		return Number(beat?.currentTime ?? -1);
	});

/** Ends every movement of the turn, the sentence's own last: that one brings the next example. */
const settle = (page: Page, which: 'sheet' | 'turn'): Promise<void> =>
	page.evaluate((which) => {
		for (const run of document.getAnimations()) {
			const beat = (run.effect as KeyframeEffect).target?.matches('.landing-ask') ?? false;
			if (beat === (which === 'turn')) run.finish();
		}
	}, which);

/** What a visitor reads on the sheet: whether the answer and the note are there to be seen. */
const onSheet = (page: Page): Promise<{ sheets: number; answer: boolean; note: boolean }> =>
	page.evaluate(() => {
		const seen = (element: Element): boolean => {
			const box = element.getBoundingClientRect();
			// Bare layers and the circle drawn around the answer are see-through: only words count.
			const hit = document
				.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
				.find((over) => over.closest('.w') && !over.closest('.ink-ring'));
			return box.width > 0 && element.contains(hit ?? null);
		};
		return {
			sheets: document.querySelectorAll('.landing-sheet .turn').length,
			answer: [...document.querySelectorAll('.landing-made [data-answer]')].some(seen),
			note: [...document.querySelectorAll('.landing-note [data-doubt]')].some(seen)
		};
	});

for (const home of HOMES) {
	test(`${home.path} says what it is and loads no SQLite on the way`, async ({ page }) => {
		const wasm: string[] = [];
		page.on('request', (request) => {
			if (request.url().endsWith('.wasm')) wasm.push(request.url());
		});
		await page.goto(home.path);
		await expect(page.getByRole('heading', { level: 1, name: home.headline })).toBeInViewport();
		for (const title of home.titles) {
			const heading = page
				.getByRole('region', { name: title, exact: true })
				.getByRole('heading', { name: title, level: 2 });
			await heading.scrollIntoViewIfNeeded();
			await expect(heading).toBeInViewport();
		}
		for (const picture of await page.getByRole('main').getByRole('img').all()) {
			if ((await picture.evaluate((element) => element.tagName)) !== 'IMG') continue;
			await picture.scrollIntoViewIfNeeded();
			await expect
				.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
				.toBeGreaterThan(0);
		}
		const widths = await page.evaluate(() => [
			document.documentElement.scrollWidth,
			document.documentElement.clientWidth
		]);
		expect(widths[0]).toBe(widths[1]);
		expect(wasm).toEqual([]);
	});

	test(`${home.path} tells a screen reader every example the scene plays`, async ({ page }) => {
		await page.goto(home.path);
		const told = page.getByRole('region', { name: home.headline }).getByRole('listitem');
		await expect(told).toHaveCount(home.asks.length);
		for (const [i, ask] of home.asks.entries()) await expect(told.nth(i)).toContainText(ask);
	});

	test(`${home.path} keeps « ${home.tryIt} » in a low window`, async ({ page, isMobile }) => {
		const sizes = isMobile
			? [
					[390, 664],
					[360, 560],
					[320, 568],
					[844, 390],
					[667, 375]
				]
			: [
					[1440, 700],
					[1366, 600],
					[1280, 560],
					[1024, 600],
					[768, 480]
				];
		await page.goto(home.path);
		const button = page
			.getByRole('region', { name: home.headline })
			.getByRole('link', { name: home.tryIt });
		for (const [width, height] of sizes) {
			await page.setViewportSize({ width, height });
			await expect(button, `${width}x${height}`).toBeInViewport({ ratio: 1 });
			const box = (await button.boundingBox())!;
			expect(box.height, `${width}x${height}`).toBeGreaterThanOrEqual(43.9);
		}
	});
}

test.describe('with motion', () => {
	test.use({ contextOptions: { reducedMotion: 'no-preference' } });

	for (const home of HOMES) {
		test(`${home.path} plays its four examples over and over, never an empty sheet`, async ({
			page
		}) => {
			await page.goto(home.path);
			const ask = page.locator('.landing-ask');
			const weight: number[] = [];
			for (let turn = 0; turn < 17; turn += 1) {
				await expect(ask).toHaveText(home.asks[turn % 4]!);
				await settle(page, 'sheet');
				await expect
					.poll(() => onSheet(page), { message: `turn ${turn}` })
					.toEqual({ sheets: 1, answer: true, note: false });
				weight.push(await page.locator('.landing-hero *').count());
				await settle(page, 'turn');
			}
			expect(weight.slice(12, 16)).toEqual(weight.slice(4, 8));
		});
	}

	test('a scroll, a touch or nightfall does not start the scene again', async ({
		page,
		isMobile
	}) => {
		await page.goto('/');
		const ask = page.locator('.landing-ask');
		// Past the first example, a start over shows: it brings the budget back.
		await expect.poll(() => beatTime(page)).toBeGreaterThan(0);
		await settle(page, 'turn');
		await expect(ask).toHaveText(HOMES[0].asks[1]);
		const goesOn = async (after: string): Promise<void> => {
			const now = await beatTime(page);
			await expect
				.poll(() => beatTime(page), { message: `stopped by ${after}` })
				.toBeGreaterThan(now + 150);
			// Read once: waiting would let a started-over loop move past the budget again.
			expect(await ask.textContent(), `started again by ${after}`).not.toContain(HOMES[0].asks[0]);
		};
		await page.evaluate(() => scrollTo(0, 120));
		await goesOn('a scroll');
		const headline = page.getByRole('heading', { level: 1 });
		await (isMobile ? headline.tap() : headline.click());
		await goesOn('a touch');
		const { width, height } = page.viewportSize()!;
		await page.setViewportSize({ width, height: height - 80 });
		await goesOn('a browser bar coming back');
		await page.emulateMedia({ colorScheme: 'dark' });
		await goesOn('nightfall');
	});

	test('a turned screen starts the examples again, whole', async ({ page }) => {
		await page.goto('/');
		const ask = page.locator('.landing-ask');
		await expect(ask).toHaveText(HOMES[0].asks[0]);
		await settle(page, 'sheet');
		await settle(page, 'turn');
		await expect(ask).toHaveText(HOMES[0].asks[1]);
		const { width, height } = page.viewportSize()!;
		await page.setViewportSize({ width: height, height: width });
		// Well before the loop would come round to the first example by itself.
		await expect(ask).toHaveText(HOMES[0].asks[0], { timeout: 5000 });
		await settle(page, 'sheet');
		await expect.poll(() => onSheet(page)).toEqual({ sheets: 1, answer: true, note: false });
	});

	test('the scene rests while it is off screen and goes on from there', async ({ page }) => {
		await page.goto('/');
		await expect.poll(() => beatTime(page)).toBeGreaterThan(300);
		await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
		const rests = () =>
			page.evaluate(() =>
				document
					.querySelector('.landing-hero')!
					.getAnimations({ subtree: true })
					.every((run) => run.playState !== 'running')
			);
		await expect.poll(rests).toBe(true);
		const rested = await beatTime(page);
		await page.evaluate(() => scrollTo(0, 0));
		await expect.poll(() => beatTime(page)).toBeGreaterThan(rested);
		expect(await beatTime(page)).toBeLessThan(rested + 1500);
	});
});

test.describe('with reduced motion', () => {
	test('the scene is one finished example, still', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('.landing-ask')).toHaveText(HOMES[0].asks[0]);
		await expect.poll(() => onSheet(page)).toEqual({ sheets: 1, answer: true, note: false });
		expect(await beatTime(page)).toBe(-1);
	});
});

test.describe('without script', () => {
	test.use({ javaScriptEnabled: false, contextOptions: { reducedMotion: 'no-preference' } });

	test('the finished table and the way in are there', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('.landing-made [data-answer]')).toBeVisible();
		await expect(page.locator('.landing-note')).toBeHidden();
		await expect(
			page.getByRole('main').getByRole('link', { name: 'Try now' }).first()
		).toHaveAttribute('href', '/app');
	});
});

test('the pocket’s phone notes an expense, then takes the visitor’s own', async ({
	page,
	isMobile
}) => {
	test.skip(isMobile, 'a phone gets a picture');
	await page.goto('/');
	const pocket = page.getByRole('region', { name: 'Noted, and back in your pocket.' });
	await pocket.scrollIntoViewIfNeeded();
	const rows = pocket.getByRole('listitem');
	await expect(rows.first()).toHaveText(/Today\s*Groceries\s*€48\.20/u);
	await pocket.getByRole('button', { name: '+1' }).click();
	await pocket.getByRole('button', { name: 'Out' }).click();
	await pocket.getByRole('button', { name: 'Add' }).click();
	await expect(rows.first()).toHaveText(/Today\s*Out\s*€1\.00/u);
});

test('the pocket’s phone is a picture under a finger, with nothing to press', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'a mouse can use it');
	await page.goto('/');
	const picture = page.getByRole('img', { name: /^An expense of €48\.20/u });
	await picture.scrollIntoViewIfNeeded();
	const add = picture.locator('button', { hasText: 'Add' });
	await add.focus();
	await expect(add).not.toBeFocused();
});

test('follows the system from day to night', async ({ page, isMobile }) => {
	const door = () =>
		page
			.getByRole('main')
			.locator('img')
			.first()
			.evaluate((image: HTMLImageElement) => image.decode().then(() => image.currentSrc));
	const device = isMobile ? 'phone' : 'desktop';
	await page.goto('/');
	expect(await door()).toContain(`scene-${device}-day`);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(door).toContain(`scene-${device}-night`);
});

test('the desktop app shows the table asked for', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('img', { name: /^Renovation/u }).first()).toBeAttached();
	await expect(async () => {
		await page.getByRole('button', { name: 'Plants' }).click();
		await expect(page.getByRole('heading', { name: 'Torsel knows who’s thirsty.' })).toBeVisible({
			timeout: 500
		});
	}).toPass();
	await expect(page.getByRole('button', { name: 'Plants' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	const desk = page.getByRole('region', { name: 'Torsel knows who’s thirsty.' });
	await expect(desk.getByRole('img', { name: /^Plants/u })).toBeVisible();
	await expect
		.poll(() =>
			desk
				.locator('img:visible')
				.first()
				.evaluate((image: HTMLImageElement) => image.naturalWidth)
		)
		.toBeGreaterThan(0);
});

test('says Claude is someone else’s', async ({ page }) => {
	await page.goto('/');
	const claude = page.getByRole('region', { name: 'Tell Claude, it’s in Torsel.' });
	await expect(
		claude.getByText('Torsel is independent from Anthropic, which makes Claude.')
	).toBeVisible();
});

test('the one button, at the top and at the foot, reaches a working app with no account', async ({
	page
}) => {
	await page.goto('/');
	const calls = page.getByRole('main').getByRole('link', { name: 'Try now' });
	await expect(calls).toHaveCount(2);
	await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(1);
	await calls.last().click();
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
		if (test.info().project.name === 'phone') await switchView(page, 'Entry');
		else await page.goto(`${page.url()}/entry`);
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

		await context.setOffline(true);
		await page.getByRole('combobox', { name: 'Name' }).fill('Added offline');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('listitem').filter({ hasText: 'Added offline' })).toBeVisible();

		await page.reload();
		await expect(page.getByRole('listitem').filter({ hasText: 'Added offline' })).toBeVisible();
	});
});

test('links privacy, terms and the legal notice from the foot of the page', async ({ page }) => {
	await page.goto('/');
	const footer = page.getByRole('contentinfo');
	await footer.getByRole('link', { name: 'Terms' }).click();
	await expect(page.getByRole('heading', { name: 'Terms', level: 1 })).toBeVisible();
	await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
	await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
	await page.getByRole('contentinfo').getByRole('link', { name: 'Legal notice' }).click();
	await expect(page.getByRole('heading', { name: 'Legal notice', level: 1 })).toBeVisible();
	await expect(page.getByText('Hetzner Online GmbH')).toBeVisible();
});

test('swaps the header for a signed-in visitor', async ({ page, account }) => {
	void account;
	await page.goto('/');
	const header = page.getByRole('banner');
	await expect(header.getByRole('link', { name: 'Open Torsel' })).toBeVisible();
	await expect(header.getByRole('link', { name: 'Sign in' })).toBeHidden();
});
