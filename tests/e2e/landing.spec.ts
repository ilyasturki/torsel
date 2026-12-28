import type { Page } from '@playwright/test';

import { expect, nameTable, switchView, test } from './harness.ts';

const HOMES = [
	{
		path: '/',
		headline: 'The app you’re missing, in one sentence.',
		tryIt: 'Try without an account',
		signUp: 'Create an account, with the assistant',
		asks: [
			'my budget this month, and what’s left',
			'my habits, to tick every day',
			'my workouts, with my records',
			'my job search, and who to chase'
		],
		titles: [
			'Torsel adds up what’s left to pay.',
			'Tell Claude, it’s in Torsel.',
			'In your pocket too.',
			'Yours is missing.'
		]
	},
	{
		path: '/fr',
		headline: 'L’app qui te manque, en une phrase.',
		tryIt: 'Essayer sans compte',
		signUp: 'Créer un compte, avec l’assistant',
		asks: [
			'mon budget du mois, et ce qu’il me reste',
			'mes habitudes, à cocher chaque jour',
			'mes séances, avec mes records',
			'mes candidatures, et qui relancer'
		],
		titles: [
			'Torsel compte ce qu’il reste à payer.',
			'Dis-le à Claude, c’est dans Torsel.',
			'Dans ta poche aussi.',
			'Il manque la tienne.'
		]
	}
] as const;

const LOOP = 36_000;

/** Where the scene is in its loop; -1 before it starts. */
const sceneTime = (page: Page): Promise<number> =>
	page.evaluate(() =>
		Number(
			document
				.getAnimations()
				.find((animation) => (animation as CSSAnimation).animationName === 'landing-made')
				?.currentTime ?? -1
		)
	);

/** The sentences and the tools a visitor sees, by their place in the loop. */
const onStage = (page: Page): Promise<{ asks: string[]; tools: number[] }> =>
	page.evaluate(() => {
		const seen = (element: Element): boolean => {
			const style = getComputedStyle(element);
			return (
				Number(style.opacity) > 0.99 && !/matrix\((?!1, 0, 0, 1, 0, 0\))/u.test(style.transform)
			);
		};
		return {
			asks: [...document.querySelectorAll('.landing-ask p')]
				.filter(seen)
				.map((ask) => ask.textContent.trim()),
			tools: [...document.querySelectorAll('.landing-made')].flatMap((tool, i) =>
				seen(tool) ? [i] : []
			)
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
		test(`${home.path} plays its four examples in turn, one at a time`, async ({ page }) => {
			await page.goto(home.path);
			await expect.poll(() => sceneTime(page)).toBeGreaterThan(0);
			for (const turn of [0, 1, 2, 3, 4]) {
				await page.evaluate(
					(at) => {
						for (const animation of document.getAnimations()) {
							animation.pause();
							animation.currentTime = at;
						}
					},
					turn * 9000 + 6000
				);
				expect(await onStage(page)).toEqual({ asks: [home.asks[turn % 4]], tools: [turn % 4] });
			}
		});
	}

	test('nothing a visitor does stops the scene or starts it again', async ({ page, isMobile }) => {
		await page.goto('/');
		await expect.poll(() => sceneTime(page)).toBeGreaterThan(300);
		let last = await sceneTime(page);
		const goesOn = async (after: string): Promise<void> => {
			const now = await sceneTime(page);
			expect(now, `restarted by ${after}`).toBeGreaterThanOrEqual(last);
			await expect
				.poll(() => sceneTime(page), { message: `stopped by ${after}` })
				.toBeGreaterThan(now + 150);
			last = await sceneTime(page);
			expect(last).toBeLessThan(LOOP);
		};
		await page.evaluate(() => scrollTo(0, 120));
		await goesOn('a scroll');
		const headline = page.getByRole('heading', { level: 1 });
		await (isMobile ? headline.tap() : headline.click());
		await goesOn('a touch');
		const { width, height } = page.viewportSize()!;
		await page.setViewportSize({ width: height, height: width });
		await goesOn('a window turned on its side');
		await page.setViewportSize({ width, height });
		await page.emulateMedia({ colorScheme: 'dark' });
		await goesOn('nightfall');
	});

	test('the scene rests while it is off screen and goes on from there', async ({ page }) => {
		await page.goto('/');
		await expect.poll(() => sceneTime(page)).toBeGreaterThan(300);
		const running = () =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter(
							(animation) =>
								(animation as CSSAnimation).animationName?.startsWith('landing-') &&
								animation.playState === 'running'
						).length
			);
		await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
		await expect.poll(running).toBe(0);
		const rested = await sceneTime(page);
		await page.evaluate(() => scrollTo(0, 0));
		await expect.poll(running).toBeGreaterThan(0);
		const back = await sceneTime(page);
		expect(back).toBeGreaterThanOrEqual(rested);
		expect(back).toBeLessThan(rested + 1500);
	});
});

test.describe('with reduced motion', () => {
	test('the scene is one finished example, still', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		expect(await onStage(page)).toEqual({ asks: [HOMES[0].asks[0]], tools: [0] });
		expect(await sceneTime(page)).toBe(-1);
	});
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
	await expect(page.getByRole('img', { name: /^Renovation/u })).toBeAttached();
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
	const plants = page.getByRole('img', { name: /^Plants/u });
	await expect
		.poll(() => plants.evaluate((image: HTMLImageElement) => image.naturalWidth))
		.toBeGreaterThan(0);
});

test('says Claude is someone else’s, and that the assistant takes an account', async ({ page }) => {
	await page.goto('/');
	const claude = page.getByRole('region', { name: 'Tell Claude, it’s in Torsel.' });
	await expect(
		claude.getByText('Torsel is independent from Anthropic, which makes Claude.')
	).toBeVisible();
	await expect(
		claude.getByRole('link', { name: 'Create an account, with the assistant' })
	).toHaveAttribute('href', '/app/login');
});

test('both calls to action reach a working app with no account', async ({ page }) => {
	await page.goto('/');
	const calls = page.getByRole('main').getByRole('link', { name: 'Try without an account' });
	await expect(calls).toHaveCount(2);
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
		await switchView(page, 'Entry');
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
