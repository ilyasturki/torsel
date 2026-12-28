import { json } from '@sveltejs/kit';

import { keepingBody, limited, refusal, tryBody } from '#lib/server/connectors/http.ts';
import { readConnector, tryConnector } from '#lib/server/connectors/store.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);
	const sent = await readJsonBody(request);
	limited(user.id);
	const id = (sent as { id?: unknown } | null)?.id;
	const stored = typeof id === 'string' ? readConnector(getDatabase(), user.id, id) : undefined;
	const body = keepingBody(sent, stored?.body);
	let keyed = true;
	try {
		const { spec, q, id, secret } = tryBody(body);
		keyed = spec.auth.kind !== 'none';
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
		return refusal(thrown, keyed);
	}
};
