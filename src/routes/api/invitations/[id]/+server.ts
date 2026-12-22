import { error, json } from '@sveltejs/kit';

import { errors } from '#lib/i18n/errors.ts';
import { share as words } from '#lib/i18n/share.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { ANSWERS, answer, invitationTo, leave } from '#lib/server/shares/invitations.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	const found = invitationTo(getDatabase(), user.id, params.id);
	if (found === null) {
		error(404, words.noInvitation);
	}
	return json(found);
};

/** Answers the invitation: `{answer}` is accept, refuse, or wait to take back a refusal. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const { user } = requireCredential(locals);
	const body = await readJsonBody(request);
	const given = ANSWERS.find((known) => known === body.answer);
	if (given === undefined) {
		error(400, errors.required('answer'));
	}
	const answered = answer(getDatabase(), user.id, params.id, given);
	switch (answered.status) {
		case 'gone':
			return error(404, words.noInvitation);
		case 'own':
			return error(409, words.ownTwin);
		case 'rival':
			return error(409, words.rival(answered.table, answered.owner));
		case 'full':
			return error(409, words.full);
		default:
			return json({ ok: true });
	}
};

/** Leaves a table the account had said yes to. */
export const DELETE: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	leave(getDatabase(), user.id, params.id);
	return json({ ok: true });
};
