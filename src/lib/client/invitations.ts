import { share as words } from '../i18n/share.ts';
import { ApiError, request, sentence } from './api.ts';
import { refusedOffline } from './events.ts';
import { syncNow } from './sync.svelte.ts';
import { showToast } from './toast.svelte.ts';

type Answer = 'accept' | 'refuse' | 'wait';

/** `gone`: there is no such invitation any more. */
export type Refusal = { text: string; gone: boolean };

async function send(id: string, answer: Answer): Promise<Refusal | null> {
	let refusal: Refusal | null = null;
	try {
		await request(`/api/invitations/${id}`, { method: 'POST', body: { answer } });
	} catch (error) {
		refusedOffline('share', error);
		const told = error instanceof ApiError && error.status >= 400 && error.status < 500;
		refusal = {
			text: told ? sentence(error.message) : words.failed,
			gone: told && error.status === 404
		};
		if (!refusal.gone) return refusal;
	}
	// The table, or the line gone, comes with it.
	await syncNow().catch(() => {});
	return refusal;
}

/** Sends the account's word on an invitation; why it wasn't taken, or null. */
export async function answerInvitation(
	id: string,
	answer: Exclude<Answer, 'wait'>
): Promise<Refusal | null> {
	const refusal = await send(id, answer);
	if (refusal === null && answer === 'refuse') {
		showToast(words.refusedOne, () => {
			void send(id, 'wait').then((failed) => {
				if (failed !== null) showToast(failed.text);
			});
		});
	}
	return refusal;
}
