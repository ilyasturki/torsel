import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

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
