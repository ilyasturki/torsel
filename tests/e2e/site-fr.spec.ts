import { LEGAL_UPDATED } from '../../src/lib/site/site.ts';
import { expect, RETRY_RESET, test } from './harness.ts';
import { SITE_ORIGIN as ORIGIN } from '../../src/lib/site/site.ts';

test('a french browser stays on the english page and finds french in the footer', async ({
	request
}) => {
	const response = await request.get('/privacy', {
		...RETRY_RESET,
		headers: { 'accept-language': 'fr-FR,fr;q=0.9' },
		maxRedirects: 0
	});
	expect(response.status()).toBe(200);
	expect(response.headers()['set-cookie']).toBeUndefined();
	expect(await response.text()).toContain('href="/fr/privacy" hreflang="fr" lang="fr">Français</a');
});

test('the french home names its language, its twin and its own card', async ({ request }) => {
	const response = await request.get('/fr', RETRY_RESET);
	expect(response.status()).toBe(200);
	const html = await response.text();
	expect(html).toContain('<html lang="fr"');
	expect(html).toContain('Un seul endroit pour tout ce que tu notes.');
	expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/fr"`);
	expect(html).toContain(`<link rel="alternate" hreflang="en" href="${ORIGIN}/"`);
	expect(html).toContain(`<link rel="alternate" hreflang="fr" href="${ORIGIN}/fr"`);
	expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${ORIGIN}/"`);
	expect(html).toContain('property="og:locale" content="fr_FR"');
	expect(html).toContain(`property="og:image" content="${ORIGIN}/og-fr.png"`);

	const english = await (await request.get('/', RETRY_RESET)).text();
	expect(english).toContain('<html lang="en"');
	expect(english).toContain(`<link rel="alternate" hreflang="fr" href="${ORIGIN}/fr"`);
	expect(english).toContain('property="og:locale" content="en_US"');
});

test('the sitemap lists both languages with their alternates', async ({ request }) => {
	const xml = await (await request.get('/sitemap.xml', RETRY_RESET)).text();
	expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
	for (const path of ['/fr', '/fr/privacy', '/fr/terms']) {
		expect(xml).toContain(`<loc>${ORIGIN}${path}</loc>`);
	}
	expect(xml).toContain(`hreflang="fr" href="${ORIGIN}/fr/terms"`);
});

test.describe('in french', () => {
	test.use({ locale: 'fr-FR' });

	test('the app sends a french reader to the french legal pages and home', async ({ page }) => {
		await page.goto('/app/login');
		await expect(page.getByRole('link', { name: 'conditions' })).toHaveAttribute(
			'href',
			'/fr/terms'
		);
		await expect(page.getByRole('link', { name: 'politique de confidentialité' })).toHaveAttribute(
			'href',
			'/fr/privacy'
		);
		const response = await page.goto('/no-such-page');
		expect(response?.status()).toBe(404);
		await expect(page.getByRole('link', { name: 'Retour à l’accueil' })).toHaveAttribute(
			'href',
			'/fr'
		);
		const foot = page.getByRole('contentinfo');
		await expect(foot.getByRole('link', { name: 'Confidentialité' })).toHaveAttribute(
			'href',
			'/fr/privacy'
		);
	});

	test('the footer switches language on the same page', async ({ page }) => {
		await page.goto('/fr/terms');
		await expect(page.getByRole('heading', { name: 'Conditions', level: 1 })).toBeVisible();
		await page.getByRole('contentinfo').getByRole('link', { name: 'English' }).click();
		await expect(page).toHaveURL(/\/terms$/u);
		await expect(page.getByRole('heading', { name: 'Terms', level: 1 })).toBeVisible();
		await page.getByRole('contentinfo').getByRole('link', { name: 'Français' }).click();
		await expect(page).toHaveURL(/\/fr\/terms$/u);
	});

	test('the legal pages read in french and link each other', async ({ page }) => {
		await page.goto('/fr/privacy');
		await expect(page.getByRole('heading', { name: 'Confidentialité', level: 1 })).toBeVisible();
		await expect(page).toHaveTitle('Confidentialité · Torsel');
		const updated = new Date(`${LEGAL_UPDATED}T12:00:00Z`).toLocaleDateString('fr-FR', {
			dateStyle: 'long',
			timeZone: 'UTC'
		});
		await expect(page.getByText(`Mis à jour le ${updated}`)).toBeVisible();
		await page.getByRole('contentinfo').getByRole('link', { name: 'Conditions' }).click();
		await expect(page).toHaveURL(/\/fr\/terms$/u);
		await page.getByRole('article').getByRole('link', { name: 'confidentialité' }).click();
		await expect(page).toHaveURL(/\/fr\/privacy$/u);
	});

	test('the home reads in french, over french lists', async ({ page }) => {
		await page.goto('/fr');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'Un seul endroit pour tout ce que tu notes'
		);
		const lists = page.getByRole('img', { name: /^Cinq listes/u });
		await expect
			.poll(() => lists.evaluate((image: HTMLImageElement) => image.currentSrc))
			.toContain('fridge-fr-');
		const ask = page.getByRole('region', { name: 'Demande ce que tu veux à ta liste' });
		await expect(ask.getByText('45,30', { exact: true })).toBeVisible();
		await expect(async () => {
			await ask.getByRole('button', { name: 'Ça fait combien en tout\u00a0?' }).click();
			await expect(ask.getByText('108,55', { exact: true })).toBeVisible({ timeout: 500 });
		}).toPass();
		const widths = await page.evaluate(() => [
			document.documentElement.scrollWidth,
			document.documentElement.clientWidth
		]);
		expect(widths[0]).toBe(widths[1]);
	});
});
