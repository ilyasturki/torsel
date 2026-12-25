import { error, json } from '@sveltejs/kit';

import type { SyncAnswer } from '#lib/core/protocol.ts';
import { MAX_SKEW_MS, OTHER_OWNER, isSyncRequest } from '#lib/core/protocol.ts';
import { errors as words } from '#lib/i18n/errors.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { syncExchange } from '#lib/server/db/records.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);

	// Before the body, which a slow network may take a while to bring.
	const now = Date.now();
	const body = await readJsonBody(request);
	if (!isSyncRequest(body)) {
		error(400, 'expected { watermark, mark, push }');
	}
	if (body.owner !== undefined && body.owner !== user.id) {
		error(OTHER_OWNER, words.otherAccount);
	}

	if (body.now !== undefined && body.push.length > 0 && Math.abs(now - body.now) > MAX_SKEW_MS) {
		return json({ now, skewed: true } satisfies SyncAnswer);
	}

	const response = syncExchange(getDatabase(), { user: user.id, path: 'device' }, body);
	return json({ now, ...response } satisfies SyncAnswer);
};
