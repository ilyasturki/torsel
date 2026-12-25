import { json } from '@sveltejs/kit';

import { limited, refusal, tryBody } from '#lib/server/connectors/http.ts';
import { tryConnector } from '#lib/server/connectors/store.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);
	const body = await readJsonBody(request);
	limited(user.id);
	try {
		const { spec, q, id, secret } = tryBody(body);
		const read = await tryConnector(getDatabase(), user.id, spec, q, { id, secret });
		return json({
			results: read.results.slice(0, 3).map(({ title, subtitle, values }) => ({
				title,
				subtitle,
				values
			})),
			paths: read.paths
		});
	} catch (thrown) {
		return refusal(thrown);
	}
};
