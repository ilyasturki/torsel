import { afterEach, describe, expect, it, vi } from 'vitest';

import { track } from './track.ts';
import { SITE_HOST } from '../site/site.ts';

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('track', () => {
	it('sends nothing without UMAMI_API_URL', () => {
		vi.stubEnv('UMAMI_API_URL', '');
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);

		track('signup', 'account-1', { method: 'email', client: 'web' });

		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('posts an anonymous event, the account id in its data, as a browser Umami keeps', () => {
		vi.stubEnv('UMAMI_API_URL', 'https://umami.example/');
		const fetchMock = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', fetchMock);

		track('rows_added', 'account-1', { via: 'device' });

		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://umami.example/api/send');
		expect(new Headers(init.headers).get('user-agent')).toMatch(/^Mozilla\/5\.0 \(X11;/u);
		expect(init.signal).toBeInstanceOf(AbortSignal);
		expect(JSON.parse(init.body as string)).toEqual({
			type: 'event',
			payload: {
				website: '5835393c-f7c8-4233-9adc-7a69a5205b2a',
				hostname: SITE_HOST,
				url: '/app',
				name: 'rows_added',
				data: { via: 'device', accountId: 'account-1' }
			}
		});
	});

	it('swallows a failed send', async () => {
		vi.stubEnv('UMAMI_API_URL', 'https://umami.example');
		const failed = Promise.reject(new Error('down'));
		vi.stubGlobal(
			'fetch',
			vi.fn(() => failed)
		);
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);

		track('table_created', 'account-1', { via: 'mcp' });
		await failed.catch(() => undefined);
		await new Promise((resolve) => setImmediate(resolve));

		process.off('unhandledRejection', unhandled);
		expect(unhandled).not.toHaveBeenCalled();
	});
});
