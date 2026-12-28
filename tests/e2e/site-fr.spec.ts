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
	expect(await response.text()).toContain(
		'href="/fr/privacy?lang=fr" hreflang="fr" lang="fr" data-sveltekit-reload="">Français</a'
	);
});

test('the home follows the visitor’s language, and never caches one for another', async ({
	request
}) => {
	const ask = (path: string, headers: Record<string, string>) =>
		request.get(path, { ...RETRY_RESET, headers, maxRedirects: 0 });
	const french = await ask('/?ref=x', { 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' });
	expect(french.status()).toBe(302);
	expect(french.headers()['location']).toBe('/fr?ref=x');
	const chosen = await ask('/', { 'accept-language': 'fr', cookie: 'lang=en' });
	const german = await ask('/', { 'accept-language': 'de-DE,de;q=0.9' });
	for (const english of [chosen, german]) {
		expect(english.status()).toBe(200);
		expect(await english.text()).toContain('<html lang="en"');
	}
	for (const answer of [french, chosen, german]) {
		expect(answer.headers()['vary']).toContain('accept-language');
		expect(answer.headers()['vary']).toContain('cookie');
		expect(answer.headers()['cache-control']).toBe('private, no-cache');
	}
});

test('the french home names its language, its twin and its own card', async ({ request }) => {
	const response = await request.get('/fr', RETRY_RESET);
	expect(response.status()).toBe(200);
	const html = await response.text();
	expect(html).toContain('<html lang="fr"');
	expect(html).toContain('<title>Torsel, l’app qui te manque, en une phrase</title>');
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
	for (const path of ['/fr', '/fr/privacy', '/fr/terms', '/fr/legal']) {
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

	test('the language chosen in the footer is kept, on the site and in the app', async ({
		page
	}) => {
		const headline = (name: string) => page.getByRole('heading', { level: 1, name });
		const other = (name: string) => page.getByRole('contentinfo').getByRole('link', { name });
		await page.goto('/');
		await expect(page).toHaveURL(/\/fr$/u);
		await expect(headline('L’app qui te manque, en une phrase.')).toBeVisible();
		await other('English').click();
		await expect(headline('The app you’re missing, in one sentence.')).toBeVisible();
		await page.goto('/');
		await expect(headline('The app you’re missing, in one sentence.')).toBeVisible();
		await page.goto('/app/login');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', '/terms');
		await page.goto('/');
		await other('Français').click();
		await expect(headline('L’app qui te manque, en une phrase.')).toBeVisible();
		await page.goto('/');
		await expect(page).toHaveURL(/\/fr$/u);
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

	test('the legal notice reads in french', async ({ page }) => {
		await page.goto('/fr');
		await page.getByRole('contentinfo').getByRole('link', { name: 'Mentions légales' }).click();
		await expect(page).toHaveURL(/\/fr\/legal$/u);
		await expect(page.getByRole('heading', { name: 'Mentions légales', level: 1 })).toBeVisible();
		await expect(page.getByText('SIRET 939 590 527 000 15')).toBeVisible();
	});
});
