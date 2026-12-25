import { error, json } from '@sveltejs/kit';

import { errors } from '#lib/i18n/errors.ts';
import { isLocale } from '#lib/i18n/locale.ts';
import { lookup as words } from '#lib/i18n/lookup.ts';
import { askedProvider } from '#lib/server/connectors/http.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { credits, details, lookupId, overLookupLimit } from '#lib/server/lookup/index.ts';

import type { RequestHandler } from './$types';

/** `?provider=&id=&language=` of a suggestion; `item` is null when the provider has nothing to give. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const { user } = requireCredential(locals);
	const provider = askedProvider(user.id, url.searchParams.get('provider'));
	const id = url.searchParams.get('id') ?? '';
	const language = url.searchParams.get('language');
	if (provider === undefined || !lookupId(provider, id)) {
		error(400, words.badRequest);
	}
	if (overLookupLimit(user.id)) {
		error(429, errors.tooMany);
	}
	const item =
		(await details(provider, [id], isLocale(language) ? language : null)).get(id) ?? null;
	return json({ item, attribution: item === null ? [] : credits(provider, [id]) });
};
