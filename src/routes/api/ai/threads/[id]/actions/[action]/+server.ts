import { error } from '@sveltejs/kit';

import { assistant as words } from '#lib/i18n/assistant.ts';
import { approveReach } from '#lib/server/agent/outbound.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

/** The person's yes to the addresses this card asks about. */
export const POST: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	if (!approveReach(getDatabase(), user.id, params.id, params.action)) error(404, words.noThread);
	return new Response(null, { status: 204 });
};
