import type { HandleClientError } from '@sveltejs/kit/hooks';

import { scriptError } from '#lib/client/events.ts';

// SvelteKit catches what a navigation or a render throws: no `error` event follows.
export const handleError: HandleClientError = ({ kind, error }) => {
	// The app's own `error()`, such as an address that leads nowhere: not a fault to log.
	if (kind === 'app') return;
	console.error(error);
	scriptError(error);
};
