import { error, json } from '@sveltejs/kit';

import { signInPath } from '#lib/core/return-path.ts';
import { isRole } from '#lib/core/shared.ts';
import { errors } from '#lib/i18n/errors.ts';
import { share as words } from '#lib/i18n/share.ts';
import { emailProblem, normalizeEmail } from '#lib/server/auth/accounts.ts';
import { INVITES } from '#lib/server/auth/rate-limit.ts';
import { siteOrigin } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import type { User } from '#lib/server/db/schema.ts';
import { deliver, shareMail } from '#lib/server/email.ts';
import { readJsonBody, requiredString } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { leave, ownTable, peopleOf, share, unshare } from '#lib/server/shares/store.ts';

import type { RequestHandler } from './$types';

function owned(user: User, table: string): string {
	const name = ownTable(getDatabase(), user.id, table);
	if (name === undefined) {
		error(404, words.notSynced);
	}
	return name;
}

export const GET: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	owned(user, params.table);
	return json({ people: peopleOf(getDatabase(), user.id, params.table) });
};

/** Shares the table with `{email}` as `{role}`, or changes that role. Whether the address has an account is never told. */
export const PUT: RequestHandler = async ({ locals, params, request, url }) => {
	const { user } = requireCredential(locals);
	const name = owned(user, params.table);
	const body = await readJsonBody(request);
	const email = normalizeEmail(requiredString(body, 'email'));
	const { role } = body;
	if (!isRole(role)) {
		error(400, errors.required('role'));
	}
	const problem = emailProblem(email);
	if (problem !== undefined || email.length > 254) {
		error(400, problem ?? errors.emailInvalid);
	}
	if (user.emailVerifiedAt === null) {
		error(403, errors.confirmFirst);
	}

	const db = getDatabase();
	const known = peopleOf(db, user.id, params.table).some((person) => person.email === email);
	// Taking back a removal tells the person nothing new.
	const mails = !known && body.notify !== false;
	if (!known && INVITES.owner.hit(user.id)) {
		error(429, errors.tooMany);
	}
	const shared = share(db, user, params.table, { email, role });
	if (shared.status === 'refused') {
		error(422, words.refused[shared.reason]);
	}

	let mailed = true;
	if (mails && shared.status === 'added') {
		const origin = siteOrigin(url);
		const link = origin === null ? null : `${origin}${signInPath(`/app/t/${params.table}`)}`;
		const from = { owner: user.email, table: name, edits: role === 'editor' };
		mailed =
			!INVITES.address.hit(email) && (await deliver(shareMail(email, from, link))) !== 'failed';
	}
	return json({ people: peopleOf(db, user.id, params.table), mailed });
};

/** Takes the table back from `{email}`; a guest naming their own address leaves it. */
export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	const { user } = requireCredential(locals);
	const email = requiredString(await readJsonBody(request), 'email');
	const db = getDatabase();
	if (normalizeEmail(email) === user.email) leave(db, user, params.table);
	else unshare(db, user.id, params.table, email);
	return json({ people: peopleOf(db, user.id, params.table) });
};
