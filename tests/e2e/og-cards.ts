import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';

import siteCopy from '../../src/lib/i18n/site.ts';

// Renders static/og.png and og-fr.png from the site catalog: `node tests/e2e/og-cards.ts`.
const root = join(import.meta.dirname, '../..');
const logo = readFileSync(join(root, 'src/lib/ui/Logo.svelte'), 'utf8');
const [mark, word] = [...logo.matchAll(/\sd="([^"]+)"/gu)].map((match) => match[1]);
const font = (subset: string): string =>
	`data:font/woff2;base64,${readFileSync(
		join(
			root,
			`node_modules/@fontsource-variable/funnel-sans/files/funnel-sans-${subset}-wght-normal.woff2`
		)
	).toString('base64')}`;

const fridge = (locale: string): string =>
	`data:image/webp;base64,${readFileSync(
		join(root, `src/lib/site/landing/fridge/fridge-${locale}-desktop-day.webp`)
	).toString('base64')}`;

const cards = { 'og.png': 'en', 'og-fr.png': 'fr' } as const;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [file, locale] of Object.entries(cards)) {
	const t = siteCopy[locale];
	await page.setContent(`<!doctype html><html lang="${locale}"><head><style>
@font-face { font-family: F; src: url(${font('latin')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: F; src: url(${font('latin-ext')}) format('woff2'); font-weight: 100 900; unicode-range: U+0100-024F; }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; color: #16171b; font-family: F; }
img { position: absolute; top: -45px; width: 1200px; }
svg { position: absolute; top: 34px; left: 40px; width: 132px; display: block; }
h1 { position: relative; max-width: 13em; margin: 88px auto 0; font-size: 58px; font-weight: 500; line-height: 1.04; letter-spacing: -0.032em; text-align: center; text-wrap: balance; }
</style></head><body>
<img src="${fridge(locale)}" alt="">
<svg viewBox="0 0 65.74 16" fill="#16171b"><path fill-rule="evenodd" d="${mark}"/><path transform="translate(22)" d="${word}"/></svg>
<h1>${t.headline}</h1></body></html>`);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: join(root, 'static', file) });
}
await browser.close();
