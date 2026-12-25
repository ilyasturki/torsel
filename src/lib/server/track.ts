import type { ClientEvent } from '../core/events.ts';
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

export function counting(): boolean {
	return envText('UMAMI_API_URL', '') !== '';
}

/** What devices counted, sent one at a time: the first one Umami does not take drops the rest. */
export async function trackClient(
	accountId: string,
	from: { client: string; version: string },
	events: ClientEvent[]
): Promise<void> {
	if (!counting()) return;
	try {
		for (const { name, at, seq, session, screen, data } of events) {
			const when = Math.min(at, Date.now());
			await send(
				name,
				accountId,
				{ ...data, ...from, screen, session, seq, at: when },
				{ url: `/app/${screen}`, timestamp: Math.floor(when / 1000) }
			);
		}
	} catch {
		// Umami down: counting is not worth a retry.
	}
}

async function send(
	name: string,
	accountId: string,
	data: Record<string, string | number>,
	more: { url?: string; timestamp?: number } = {}
) {
	const api = envText('UMAMI_API_URL', '');
	if (api === '') return;
	const answered = await fetch(`${api.replace(/\/$/u, '')}/api/send`, {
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
				url: more.url ?? '/app',
				timestamp: more.timestamp,
				name,
				data: { ...data, accountId }
			}
		}),
		signal: AbortSignal.timeout(5000)
	});
	if (!answered.ok) throw new Error(`Umami answered ${answered.status}`);
}
