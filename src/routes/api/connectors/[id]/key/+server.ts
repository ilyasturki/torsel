import { json } from '@sveltejs/kit';

import { keyBody, limited, refusal } from '#lib/server/connectors/http.ts';
import { keyConnector, publicConnector } from '#lib/server/connectors/store.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';

import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, params }) => {
	const { user } = requireCredential(locals);
	const body = await readJsonBody(request);
	limited(user.id);
	try {
		const { version, secret } = keyBody(body);
		const { row, results, word } = await keyConnector(
			getDatabase(),
			user.id,
			params.id,
			version,
			secret
		);
		return json({ connector: publicConnector(row), results, word });
	} catch (thrown) {
		return refusal(thrown);
	}
};
