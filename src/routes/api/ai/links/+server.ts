import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { LINK_MODES } from '#lib/core/links.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { users } from '#lib/server/db/schema.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);
	const { mode } = await readJsonBody(request);
	const links = LINK_MODES.find((one) => one === mode);
	if (links === undefined) error(400, `mode must be one of: ${LINK_MODES.join(', ')}`);
	getDatabase().update(users).set({ links }).where(eq(users.id, user.id)).run();
	return new Response(null, { status: 204 });
};
