import { error, json } from '@sveltejs/kit';

import { issueEmailToken } from '#lib/server/auth/email-tokens.ts';
import { olderOrigin, siteOrigin } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { signInLink } from '#lib/server/http/sign-in.ts';

import type { RequestHandler } from './$types';

/** A browser signed in at a former address gets a one-time link that signs it in at the new one. */
export const POST: RequestHandler = async ({ locals, request, url }) => {
	const origin = siteOrigin(url);
	const { user, token } = requireCredential(locals);
	// Following a sign-in link proves the address, which would drop a password never confirmed.
	if (
		origin === null ||
		olderOrigin(request) === null ||
		token.kind !== 'web' ||
		user.emailVerifiedAt === null
	) {
		error(404);
	}
	const { to } = await readJsonBody(request);
	const link = issueEmailToken(getDatabase(), user.id, 'login');
	return json({ url: signInLink(origin, link.token, to) });
};
