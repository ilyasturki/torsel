import { describe, expect, it } from 'vitest';

import { scrubbed } from './scrub.ts';
import { SITE_ORIGIN } from '../site/site.ts';

describe('scrubbed', () => {
	it('sends the kind of an app screen, not the table, the token or the title', () => {
		expect(
			scrubbed(
				{
					url: `${SITE_ORIGIN}/app/t/musculation/serie?x=1`,
					referrer: '/app/t/restos',
					title: 'Musculation · Torsel'
				},
				'form',
				SITE_ORIGIN
			)
		).toEqual({ url: '/app/form', referrer: '/app/table', title: '/app/form' });
		expect(scrubbed({ url: '/v/Abc123', title: 'Restos' }, 'other', SITE_ORIGIN)).toEqual({
			url: '/v',
			title: '/v'
		});
	});

	it('leaves a public page and an outside referrer as they are', () => {
		const page = { url: '/fr/privacy', referrer: 'https://example.com/app/x', title: 'Torsel' };

		expect(scrubbed(page, 'other', SITE_ORIGIN)).toEqual(page);
	});
});
