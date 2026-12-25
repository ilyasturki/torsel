import { json } from '@sveltejs/kit';

import { emailDelivers, googleClient, oauthOrigin, signUpOpen } from '#lib/server/config.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url }) =>
	json({
		signUp: signUpOpen(),
		google: googleClient(url) !== null,
		emailDelivers: emailDelivers(),
		oauth: oauthOrigin(request, url) !== null
	});
