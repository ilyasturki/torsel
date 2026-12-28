import { error, json } from '@sveltejs/kit';

import { keepingBody, patchBody, refusal } from '#lib/server/connectors/http.ts';
import {
	approveConnector,
	publicConnector,
	readConnector,
	removeConnector,
	restoreConnector,
	saveConnector
} from '#lib/server/connectors/store.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

/**
 * `{approve: version}` says yes to a proposal as it was shown; `{spec}` rewrites it by hand;
 * `{restore: true}` takes back a removal.
 */
export const PATCH: RequestHandler = async ({ request, locals, params }) => {
	const { user } = requireCredential(locals);
	const sent = await readJsonBody(request);
	const db = getDatabase();
	const body = keepingBody(sent, readConnector(db, user.id, params.id)?.body);
	try {
		const { approval, saved } = patchBody(body);
		const row =
			approval !== null
				? approveConnector(db, user.id, params.id, approval.approve, approval.secret ?? null)
				: saved === null
					? restoreConnector(db, user.id, params.id)
					: saveConnector(db, user.id, {
							...saved,
							id: params.id,
							approved: true,
							sample: readConnector(db, user.id, params.id)?.sample ?? []
						});
		return json({ connector: publicConnector(row) });
	} catch (thrown) {
		return refusal(thrown);
	}
};

export const DELETE: RequestHandler = ({ locals, params }) => {
	const { user } = requireCredential(locals);
	if (!removeConnector(getDatabase(), user.id, params.id)) error(404);
	return new Response(null, { status: 204 });
};
