import type { Path } from '../core/access.ts';
import { SITE_ORIGIN, UMAMI_WEBSITE_ID } from '../site/site.ts';
import { envText } from './env.ts';

/** Each event and its data: random ids and small enums only. */
export type ProductEvents = {
	signup: { method: 'google' | 'email'; client: 'web' | 'app' };
	table_created: { via: Path };
	rows_added: { via: Path };
};

export type ProductEvent = keyof ProductEvents;

// The account id rides in `data`, never as the payload `id`, which would make it an identifying Umami session.
export function track<Name extends ProductEvent>(
	name: Name,
	accountId: string,
	data: ProductEvents[Name]
): void {
	void send(name, accountId, data).catch(() => {});
}

async function send(name: ProductEvent, accountId: string, data: Record<string, string>) {
	const api = envText('UMAMI_API_URL', '');
	if (api === '') return;
	await fetch(`${api.replace(/\/$/u, '')}/api/send`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			// Umami drops any User-Agent its isbot (^5) flags, "Torsel/1" and "(compatible; …)" included.
			'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Torsel'
		},
		body: JSON.stringify({
			type: 'event',
			payload: {
				website: UMAMI_WEBSITE_ID,
				hostname: new URL(SITE_ORIGIN).hostname,
				url: '/app',
				name,
				data: { ...data, accountId }
			}
		}),
		signal: AbortSignal.timeout(5000)
	});
}
