import { error, json } from '@sveltejs/kit';

import { signInPath } from '#lib/core/return-path.ts';
import type { Role } from '#lib/core/shared.ts';
import { isRole } from '#lib/core/shared.ts';
import { errors } from '#lib/i18n/errors.ts';
import { share as words } from '#lib/i18n/share.ts';
import { emailProblem, normalizeEmail } from '#lib/server/auth/accounts.ts';
import { INVITES, mailsSpent, mayMail } from '#lib/server/auth/rate-limit.ts';
import { siteOrigin } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import type { User } from '#lib/server/db/schema.ts';
import { deliver, shareMail } from '#lib/server/email.ts';
import { readJsonBody, requiredString } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { guestBase } from '#lib/server/shares/grants.ts';
import { giveRole, ownTable, peopleOf, share, unshare } from '#lib/server/shares/store.ts';

import type { RequestHandler } from './$types';

function owned(user: User, table: string): string {
	const name = ownTable(getDatabase(), user.id, table);
	if (name === undefined) {
		error(404, words.notSynced);
	}
	return name;
}

/** The list as the dialog shows it: who is still waiting and can't be mailed again today. */
function listed(user: User, table: string) {
	return peopleOf(getDatabase(), user.id, table).map((person) =>
		person.state === 'pending' && mailsSpent(user.id, person.email)
			? { ...person, spent: true }
			: person
	);
}

function roleIn(body: Record<string, unknown>): Role {
	if (!isRole(body.role)) {
		error(400, errors.required('role'));
	}
	return body.role;
}

/** Whether the invitation left by mail: a server with no mail service only logs it. */
async function mailInvitation(
	user: User,
	to: { table: string; name: string; email: string; role: Role },
	url: URL
): Promise<boolean> {
	if (!mayMail(user.id, to.email)) return false;
	const origin = siteOrigin(url);
	const invitation = `/app/invitation/${guestBase(user.id, to.table)}`;
	const link = origin === null ? null : `${origin}${signInPath(invitation)}`;
	const from = { owner: user.email, table: to.name, edits: to.role === 'editor' };
	return (await deliver(shareMail(to.email, from, link))) === 'sent';
}

export const GET: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	owned(user, params.table);
	return json({ people: listed(user, params.table) });
};

/** Invites `{email}` to the table as `{role}`. Whether the address has an account is never told. */
export const PUT: RequestHandler = async ({ locals, params, request, url }) => {
	const { user } = requireCredential(locals);
	const name = owned(user, params.table);
	const body = await readJsonBody(request);
	const email = normalizeEmail(requiredString(body, 'email'));
	const role = roleIn(body);
	const problem = emailProblem(email);
	if (problem !== undefined || email.length > 254) {
		error(400, problem ?? errors.emailInvalid);
	}
	if (user.emailVerifiedAt === null) {
		error(403, errors.confirmFirst);
	}

	const db = getDatabase();
	const known = peopleOf(db, user.id, params.table).some(
		(person) => person.email === email && person.state !== 'refused'
	);
	// Taking back a removal tells the person nothing new.
	const undo = body.notify === false;
	if (!known) {
		const often = INVITES.pair.hit(JSON.stringify([user.id, email]));
		if (INVITES.owner.hit(user.id) || often) {
			error(429, errors.tooMany);
		}
	}
	const shared = share(db, user, params.table, { email, role, undo });
	if (shared.status === 'refused') {
		error(422, words.refused[shared.reason]);
	}

	const mailed =
		!undo && (await mailInvitation(user, { table: params.table, name, email, role }, url));
	return json({ people: listed(user, params.table), mailed });
};

/** Mails `{email}` its invitation again while it waits for an answer; `mailed` is left out once it no longer does. */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
	const { user } = requireCredential(locals);
	const name = owned(user, params.table);
	const email = normalizeEmail(requiredString(await readJsonBody(request), 'email'));
	const people = peopleOf(getDatabase(), user.id, params.table);
	const person = people.find((held) => held.email === email && held.state === 'pending');
	if (person === undefined) {
		return json({ people: listed(user, params.table) });
	}
	const { role } = person;
	const mailed = await mailInvitation(user, { table: params.table, name, email, role }, url);
	return json({ people: listed(user, params.table), mailed });
};

/** Changes what `{email}` may do to `{role}`. */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const { user } = requireCredential(locals);
	const body = await readJsonBody(request);
	const role = roleIn(body);
	const db = getDatabase();
	if (!giveRole(db, user.id, params.table, requiredString(body, 'email'), role)) {
		error(404, words.notListed);
	}
	return json({ people: listed(user, params.table) });
};

/** Takes the table back from `{email}`. */
export const DELETE: RequestHandler = async ({ locals, params, request }) => {
	const { user } = requireCredential(locals);
	const email = requiredString(await readJsonBody(request), 'email');
	const db = getDatabase();
	unshare(db, user.id, params.table, email);
	return json({ people: listed(user, params.table) });
};
