import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { KNOWN } from '../server/agent/weigh.ts';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const said = (page: string): string =>
	read(`legal/Privacy${page}.svelte`)
		.replace(/<[^>]*>/gu, ' ')
		.replace(/\s+/gu, ' ');

it.each([
	['En', /server (?:also )?opens the pages/u, /request to the assistant/u, /fill/u],
	['Fr', /serveur de Torsel ouvre (?:aussi )?les pages/u, /demande faite à l’assistant/u, /rempl/u]
])('the privacy page (%s) says only a request opens web pages', (page, opens, request, fill) => {
	const [sentence] = said(page)
		.split('. ')
		.filter((one) => opens.test(one));
	expect(sentence).toMatch(request);
	expect(sentence).not.toMatch(fill);
});

it.each([
	[
		'En',
		/the AI may send a title, a name or a few words from your tables to sites like (\S+) or (\S+)\./u,
		'Always ask',
		/in Settings, except for web search and record lookups\./u
	],
	[
		'Fr',
		/l’IA peut envoyer un titre, un nom ou quelques mots de tes tables à des sites comme (\S+) ou (\S+)\./u,
		'Toujours demander',
		/dans les Réglages, sauf pour la recherche web et la recherche de fiches\./u
	]
])(
	'the privacy page (%s) says table content may go to known sites, and the way out',
	(page, sends, choice, except) => {
		const [, ...examples] = sends.exec(said(page)) ?? [];
		expect(examples).toHaveLength(2);
		for (const site of examples) {
			const name = site.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
			expect(KNOWN.map((known) => known.site)).toContain(name);
		}
		expect(said(page)).toContain(choice);
		expect(said(page)).toMatch(except);
		expect(read('../i18n/settings.ts')).toContain(`alwaysAsk: '${choice}'`);
	}
);

it.each([
	['En', /even an AI you connected yourself, may also be shown to it/u],
	['Fr', /même une IA que tu as connectée, peut aussi lui être montrée/u]
])('the privacy page (%s) names who receives data', (page, connected) => {
	for (const name of ['Anthropic', 'Brevo', 'Cloudflare', 'Google', 'Hetzner', 'Umami']) {
		expect(said(page)).toContain(name);
	}
	expect(said(page)).toMatch(connected);
});
