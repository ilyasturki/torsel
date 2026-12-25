import { json } from '@sveltejs/kit';

import { olderOrigin, siteOrigin } from '#lib/server/config.ts';
import { publicToken, publicUser } from '#lib/server/http/shapes.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, request, url }) => {
	// Asked at an older address, the app learns where to continue.
	const movedTo = olderOrigin(request) === null ? undefined : siteOrigin(url);
	if (locals.credential === null) {
		return json({ user: null, credential: null, movedTo, takesOwner: true });
	}

	const { user, token } = locals.credential;

	const credential = publicToken(token, true);
	return json({ user: publicUser(user), credential, movedTo, takesOwner: true });
};
