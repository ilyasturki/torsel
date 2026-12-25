import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import { guardedFetch } from './guard.ts';

const sent: string[] = [];

vi.mock('node:https', async (original) => ({
	...(await original<typeof import('node:https')>()),
	request: (url: URL, _options: unknown, answer: (response: unknown) => void) => {
		sent.push(url.href);
		return Object.assign(new EventEmitter(), {
			end() {
				const response = Object.assign(new PassThrough(), {
					statusCode: 302,
					headers: { location: `http://example.com${url.search}` }
				});
				answer(response);
				response.end();
			}
		});
	}
}));

describe('a redirect from https', () => {
	it('is not followed in clear, where the query would be read on the way', async () => {
		const budget = { accept: '*/*', timeoutMs: 2000, maxBytes: 5000, maxRedirects: 3 };
		await expect(guardedFetch('https://example.com/?q=Dune', budget)).rejects.toMatchObject({
			reason: 'network'
		});
		expect(sent).toEqual(['https://example.com/?q=Dune']);
	});
});
