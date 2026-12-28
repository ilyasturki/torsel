import type { Handle } from '@sveltejs/kit/hooks';
import { building } from '$app/env';

import {
	BASE_LOCALE,
	LANG_COOKIE,
	acceptedLanguages,
	chosenLocale,
	isLocale,
	pickLocale,
	type Locale
} from '../../i18n/locale.ts';
import { secureCookies } from '../auth/session.ts';
import { inLocale, store } from './locale-store.ts';

export { inLocale };

export function requestLocale(request: Request): Locale {
	return (
		chosenLocale(request.headers.get('cookie')) ??
		pickLocale(acceptedLanguages(request.headers.get('accept-language')))
	);
}

const LANDING = '/(site)/[[lang=lang]]';
const YEAR_S = 365 * 24 * 3600;

function redirect(location: string, headers: Record<string, string>): Response {
	return new Response(null, {
		status: 302,
		headers: { location, 'cache-control': 'private, no-cache', ...headers }
	});
}

/** `?lang=` keeps a choice, without a script; the address it was asked on then stays clean. */
function keepChoice(request: Request, url: URL): Response | null {
	const picked = url.searchParams.get(LANG_COOKIE);
	if (!isLocale(picked)) return null;
	const clean = new URL(url);
	clean.searchParams.delete(LANG_COOKIE);
	const secure = secureCookies(request, url) ? '; Secure' : '';
	return redirect(`${clean.pathname}${clean.search}`, {
		'set-cookie': `${LANG_COOKIE}=${picked}; Path=/; Max-Age=${YEAR_S}; SameSite=Lax${secure}`
	});
}

export const handleLocale: Handle = async ({ event, resolve }) => {
	const site = event.route.id?.startsWith('/(site)') === true;
	// A site page is written in the language of its address; only the root sends a reader elsewhere.
	const prefix = event.params.lang;
	const tags = acceptedLanguages(event.request.headers.get('accept-language'));
	const reader = requestLocale(event.request);
	const locale = site ? (isLocale(prefix) ? prefix : BASE_LOCALE) : reader;
	// The worker caches the /app shell and the Android build bakes in the static fallback: the client names their language.
	const shell = event.route.id?.startsWith('/app') === true || (building && !site);

	const read = event.request.method === 'GET' || event.request.method === 'HEAD';
	// The one address that follows the reader: its English page is what a crawler, naming no language, gets.
	const root = event.route.id === LANDING && prefix === undefined;
	if (site && read) {
		const kept = keepChoice(event.request, event.url);
		if (kept !== null) return kept;
		if (root && reader !== BASE_LOCALE) {
			return redirect(`/${reader}${event.url.search}`, { vary: 'accept-language, cookie' });
		}
	}

	const response = await store.run({ locale, tags }, () =>
		resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%lang%', shell ? '' : locale)
		})
	);
	if (root) {
		response.headers.set('vary', 'accept-language, cookie');
		// The 308 to the site's new address keeps its own header: it is the same for everyone.
		if (response.status !== 308) response.headers.set('cache-control', 'private, no-cache');
	}
	return response;
};
