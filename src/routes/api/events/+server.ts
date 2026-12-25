import { error, json } from '@sveltejs/kit';

import { CLIENTS, MAX_BATCH, readEvent } from '#lib/core/events.ts';
import { errors } from '#lib/i18n/errors.ts';
import { slidingWindow } from '#lib/server/auth/rate-limit.ts';
import { readJsonBody } from '#lib/server/http/body.ts';
import { requireCredential } from '#lib/server/http/guards.ts';
import { counting, trackClient } from '#lib/server/track.ts';

import type { RequestHandler } from './$types';

// Far above a person's pace: a device sends what it kept offline in one go.
const perAccount = slidingWindow(200, 10 * 60 * 1000);
const MAX_BYTES = 32_000;

export const POST: RequestHandler = async ({ request, locals }) => {
	const { user } = requireCredential(locals);
	if (!counting()) return json({ on: false });
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) {
		error(413, errors.tooMany);
	}
	const body = await readJsonBody(request);
	const { client, version, events } = body;
	if (
		!(CLIENTS as readonly unknown[]).includes(client) ||
		typeof version !== 'string' ||
		!/^[\w.-]{1,20}$/u.test(version) ||
		!Array.isArray(events) ||
		events.length > MAX_BATCH
	) {
		error(400, 'expected { client, version, events }');
	}
	// Past the cap the rest of a batch is dropped, not asked for again.
	const read = events
		.map(readEvent)
		.filter((event) => event !== null)
		.filter(() => !perAccount.hit(user.id));
	void trackClient(user.id, { client: client as string, version }, read);
	return json({ on: true });
};
