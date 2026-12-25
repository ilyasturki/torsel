import { json } from '@sveltejs/kit';

import { refusal, saveBody } from '#lib/server/connectors/http.ts';
import { listConnectors, publicConnector, saveConnector } from '#lib/server/connectors/store.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	const { user } = requireCredential(locals);
	return json({ connectors: listConnectors(getDatabase(), user.id).map(publicConnector) });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);
	const body = await readJsonBody(request);
	try {
		const saved = saveBody(body);
		const row = saveConnector(getDatabase(), user.id, { ...saved, approved: true, sample: [] });
		return json({ connector: publicConnector(row) }, { status: 201 });
	} catch (thrown) {
		return refusal(thrown);
	}
};
