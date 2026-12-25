import type { HandleClientError } from '@sveltejs/kit/hooks';

import { scriptError } from '#lib/client/events.ts';

// SvelteKit catches what a navigation or a render throws: no `error` event follows.
export const handleError: HandleClientError = ({ error }) => {
	console.error(error);
	scriptError(error);
};
