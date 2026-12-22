import { error } from '@sveltejs/kit';

import { assistant as words } from '#lib/i18n/assistant.ts';
import { restoreThread } from '#lib/server/agent/threads.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	if (!restoreThread(getDatabase(), user.id, params.id)) {
		error(404, words.noThread);
	}
	return new Response(null, { status: 204 });
};
