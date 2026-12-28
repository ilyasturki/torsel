import { json } from '@sveltejs/kit';

import type { RequestHandler } from './$types';

// The released app asks before it offers a code: one answer for every address lets it ask for one.
export const POST: RequestHandler = () =>
	json({ exists: true, verified: true, hasPassword: false, hasGoogle: false });
