import { error, json } from '@sveltejs/kit';

import { NEAR } from '#lib/core/lookup.ts';
import { errors } from '#lib/i18n/errors.ts';
import { isLocale } from '#lib/i18n/locale.ts';
import { lookup as words } from '#lib/i18n/lookup.ts';
import { askedProvider } from '#lib/server/connectors/http.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { overLookupLimit, suggest } from '#lib/server/lookup/index.ts';

import type { RequestHandler } from './$types';

/**
 * `?provider=&q=`, `language=` of the table the results are for and, for places, `near=lat,lon` or
 * `scope=area` to find where to search around.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const { user } = requireCredential(locals);
	const provider = askedProvider(user.id, url.searchParams.get('provider'));
	const near = url.searchParams.get('near');
	const language = url.searchParams.get('language');
	if (provider === undefined || (near !== null && !NEAR.test(near))) {
		error(400, words.badRequest);
	}
	if (overLookupLimit(user.id)) {
		error(429, errors.tooMany);
	}
	const found = await suggest(provider, url.searchParams.get('q') ?? '', {
		near,
		area: url.searchParams.get('scope') === 'area',
		language: isLocale(language) ? language : null
	});
	// A connected service's suggestions go under the name it was given.
	return json(typeof provider === 'string' ? found : { ...found, name: provider.name });
};
