import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { KNOWN } from '../server/agent/weigh.ts';

it.each([
	['En', /server (?:also )?opens the pages/u, /request to the assistant/u, /fill/u],
	['Fr', /serveur de Torsel ouvre (?:aussi )?les pages/u, /demande faite à l’assistant/u, /rempl/u]
])('the privacy page (%s) says only a request opens web pages', (page, opens, request, fill) => {
	const source = readFileSync(new URL(`legal/Privacy${page}.svelte`, import.meta.url), 'utf8');
	const [sentence] = source
		.replace(/\s+/gu, ' ')
		.split('. ')
		.filter((one) => opens.test(one));
	expect(sentence).toMatch(request);
	expect(sentence).not.toMatch(fill);
});

it.each([
	['En', 'By default, the assistant', /without asking you/u, 'Always ask'],
	['Fr', 'Par défaut, l’assistant', /sans te demander/u, 'Toujours demander']
])(
	'the privacy page (%s) names every site that may receive table content unasked, and the way out',
	(page, start, unasked, choice) => {
		const source = readFileSync(new URL(`legal/Privacy${page}.svelte`, import.meta.url), 'utf8');
		const said = source
			.replace(/\s+/gu, ' ')
			.split('<p>')
			.find((one) => one.trim().startsWith(start));
		const named = said
			?.normalize('NFKD')
			.replace(/[\p{M}\s.]/gu, '')
			.toLowerCase()
			.replace('wiktionnaire', 'wiktionary');
		for (const { site } of KNOWN) expect(named).toContain(site);
		expect(said).toMatch(unasked);
		expect(said).toContain(choice);
	}
);
