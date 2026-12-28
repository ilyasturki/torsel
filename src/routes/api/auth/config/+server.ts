import { json } from '@sveltejs/kit';

import { emailDelivers, googleClient, oauthOrigin, signUpOpen } from '#lib/server/config.ts';
import { publicHttps } from '#lib/server/net/guard.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url }) => {
	const issuer = oauthOrigin(request, url);
	return json({
		signUp: signUpOpen(),
		google: googleClient(url) !== null,
		emailDelivers: emailDelivers(),
		oauth: issuer !== null,
		reachable: issuer !== null && publicHttps(issuer)
	});
};
