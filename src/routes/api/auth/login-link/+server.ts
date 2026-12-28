import { error, json } from '@sveltejs/kit';

import {
	emailProblem,
	findUserByEmail,
	insertUser,
	normalizeEmail
} from '#lib/server/auth/accounts.ts';
import { LIMITS, enforce } from '#lib/server/auth/rate-limit.ts';
import { signUpOpen } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody, requiredString } from '#lib/server/http/body.ts';
import { sendSignInMail } from '#lib/server/http/sign-in.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	const body = await readJsonBody(request);
	const email = normalizeEmail(requiredString(body, 'email'));

	enforce(LIMITS.link, getClientAddress(), email);

	const problem = emailProblem(email);
	if (problem !== undefined) {
		error(400, problem);
	}

	const db = getDatabase();
	const open = signUpOpen();
	const user =
		findUserByEmail(db, email) ??
		(open ? db.transaction((tx) => insertUser(tx, { email })) : undefined);

	if (user !== undefined) {
		const sent = sendSignInMail(
			db,
			{ request, url },
			user,
			user.emailVerifiedAt === null ? 'verify' : 'login',
			body.to,
			body.client === 'device' ? 'device' : 'web'
		);
		// A closed server mails existing accounts alone: waiting, or failing, would tell them apart.
		if (open) await sent;
		else sent.catch((failure: unknown) => console.error('sign-in mail failed:', failure));
	}

	return json({ status: 'ok' });
};
