import { error, json } from '@sveltejs/kit';

import { NEAR, isLookupProvider } from '#lib/core/lookup.ts';
import { errors } from '#lib/i18n/errors.ts';
import { isLocale } from '#lib/i18n/locale.ts';
import { lookup as words } from '#lib/i18n/lookup.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { overLookupLimit, suggest } from '#lib/server/lookup/index.ts';

import type { RequestHandler } from './$types';

/**
 * `?provider=&q=`, `language=` of the table the results are for and, for places, `near=lat,lon` or
 * `scope=area` to find where to search around.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const { user } = requireCredential(locals);
	const provider = url.searchParams.get('provider');
	const near = url.searchParams.get('near');
	const language = url.searchParams.get('language');
	if (!isLookupProvider(provider) || (near !== null && !NEAR.test(near))) {
		error(400, words.badRequest);
	}
	if (overLookupLimit(user.id)) {
		error(429, errors.tooMany);
	}
	return json(
		await suggest(provider, url.searchParams.get('q') ?? '', {
			near,
			area: url.searchParams.get('scope') === 'area',
			language: isLocale(language) ? language : null
		})
	);
};
