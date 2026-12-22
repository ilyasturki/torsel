import { share as words } from '../i18n/share.ts';
import { ApiError, request, sentence } from './api.ts';
import { syncNow } from './sync.svelte.ts';
import { showToast } from './toast.svelte.ts';

type Answer = 'accept' | 'refuse' | 'wait';

async function send(id: string, answer: Answer): Promise<string | null> {
	try {
		await request(`/api/invitations/${id}`, { method: 'POST', body: { answer } });
	} catch (error) {
		return error instanceof ApiError && error.status >= 400 && error.status < 500
			? sentence(error.message)
			: words.failed;
	}
	// The table, or the line gone, comes with it.
	await syncNow().catch(() => {});
	return null;
}

/** Sends the account's word on an invitation; why it wasn't taken, or null. */
export async function answerInvitation(id: string, answer: Answer): Promise<string | null> {
	const problem = await send(id, answer);
	if (problem === null && answer === 'refuse') {
		showToast(words.refusedOne, () => {
			void send(id, 'wait').then((failed) => {
				if (failed !== null) showToast(failed);
			});
		});
	}
	return problem;
}
