import { LOCALES, type Locale } from '#lib/i18n/locale.ts';

export const SITE_ORIGIN = 'https://torsel.app';
export const SITE_HOST = new URL(SITE_ORIGIN).host;
// Where the official Android app pointed before 2026-12-25, and still answering: installed copies start there.
export const FORMER_ORIGIN = 'https://torsel.ilyasturki.com';
export const UMAMI_WEBSITE_ID = '5835393c-f7c8-4233-9adc-7a69a5205b2a';
export const SITE_NAME = 'Torsel';
export const REPOSITORY = 'https://github.com/ilyasturki/torsel';
export const STUDIO = 'https://t2d.studio';
export const LEGAL_NAME = 'Ilyas Turki EI';
export const LEGAL_REGISTRATION = 'SIREN 939 590 527';
export const PUBLISHER = {
	address: '33 rue du Rossignol, 95800 Courdimanche, France',
	phone: '+33 7 69 18 39 33',
	email: 'contact@t2d.studio',
	siret: 'SIRET 939 590 527 000 15',
	vat: {
		en: 'VAT not applicable, article 293 B of the French General Tax Code (CGI)',
		fr: 'TVA non applicable, article 293 B du CGI'
	}
};
export const HOST_PHONE = '+49 9831 505-0';
export const CONTACT = 'me@ilyasturki.com';
export const LEGAL_UPDATED = '2026-12-25';

export const SITE_DESCRIPTION =
	'Say what you want to keep track of: Torsel makes it an app of your own, with its photos, its sums and its charts. It works offline, on Android too, and its code is open.';

/** What robots.txt keeps crawlers off and the sitemap leaves out. `/app$`: robots rules match by prefix. */
export const PRIVATE_ROBOTS_RULES = ['/app$', '/app/', '/api/'];

export const PUBLIC_PAGES = ['/', '/privacy', '/terms', '/legal', '/docs/api'];

export const SITE_LOCALES = LOCALES;

export type SiteLocale = Locale;

export const OG_IMAGE: Record<SiteLocale, string> = { en: '/og.png', fr: '/og-fr.png' };

export const OG_LOCALE: Record<SiteLocale, string> = { en: 'en_US', fr: 'fr_FR' };

/** A site page's address in `locale`: English at the root, French under `/fr`. */
export function localePath(locale: SiteLocale, path: string): string {
	if (locale === 'en') return path;
	return path === '/' ? '/fr' : `/fr${path}`;
}

/** The page a site address shows, whatever its language. */
export function basePath(path: string): string {
	if (path === '/fr' || path === '/fr/') return '/';
	return path.startsWith('/fr/') ? path.slice(3) : path;
}

export function pathLocale(path: string): SiteLocale {
	return path === '/fr' || path.startsWith('/fr/') ? 'fr' : 'en';
}

export function canonical(path: string): string {
	return new URL(path, SITE_ORIGIN).href;
}

export function telephone(number: string): string {
	return `tel:${number.replace(/[^+\d]/gu, '')}`;
}
