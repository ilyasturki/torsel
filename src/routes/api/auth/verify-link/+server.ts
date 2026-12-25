import { error, json } from '@sveltejs/kit';

import { consumeEmailToken, emailTokenOwner } from '#lib/server/auth/email-tokens.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody, requiredString } from '#lib/server/http/body.ts';
import { finishProof } from '#lib/server/http/sign-in.ts';

import type { RequestHandler } from './$types';
import { errors } from '#lib/i18n/errors.ts';

export const POST: RequestHandler = async (event) => {
	const body = await readJsonBody(event.request);
	const db = getDatabase();

	const token = requiredString(body, 'token');

	// A link never replaces another account's session: unspent, it works once that one signs out.
	const owner = emailTokenOwner(db, token);
	const open = event.locals.credential?.user;
	if (owner !== null && open !== undefined && open.id !== owner) {
		return json({ message: errors.otherOpen, email: open.email }, { status: 409 });
	}

	const consumed = consumeEmailToken(db, token);
	if (consumed === null) {
		error(401, errors.badLink);
	}

	const response = finishProof(db, event, consumed.userId, { kind: 'web' }, undefined);
	if (response === null) {
		error(401, errors.badLink);
	}
	return response;
};
