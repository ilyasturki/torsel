import { json } from '@sveltejs/kit';

import { openApiDocument } from '#lib/server/api/openapi.ts';
import { answeringOrigin, oauthOrigin } from '#lib/server/config.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url }) =>
	json(
		openApiDocument(
			answeringOrigin(request, url) ?? url.origin,
			oauthOrigin(request, url),
			import.meta.env.APP_VERSION
		),
		{ headers: { 'cache-control': 'public, max-age=300' } }
	);
