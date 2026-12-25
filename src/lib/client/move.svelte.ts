import { request } from './api.ts';
import { app } from './app.svelte.ts';
import { draftKeys } from './drafts.ts';
import { countOutbox, outbox } from './images.svelte.ts';
import { holdsUnsent } from './local.ts';
import { me } from './session.svelte.ts';
import { sync, syncNow } from './sync.svelte.ts';

const ANSWERED = 'torsel.moved';

export const move = $state({ offered: false });

// What only this browser holds would stay behind at the address being left.
async function nothingLeftHere(): Promise<boolean> {
	const db = await app.store();
	await countOutbox();
	return (
		db !== undefined &&
		!!me.account &&
		sync.status === 'idle' &&
		!app.saveFailed &&
		outbox.waiting === 0 &&
		!(await holdsUnsent(db)) &&
		// An offer is a suggestion nobody typed.
		draftKeys().every((key) => key.startsWith('offer.'))
	);
}

export async function considerMove(): Promise<void> {
	if (sync.movedTo !== null && localStorage.getItem(ANSWERED) !== sync.movedTo) {
		move.offered = await nothingLeftHere();
	}
}

/** Offered once: taken or closed, this browser is not asked again. */
export function declineMove(): void {
	if (sync.movedTo !== null) localStorage.setItem(ANSWERED, sync.movedTo);
	move.offered = false;
}

export async function followMove(): Promise<void> {
	const { movedTo } = sync;
	await syncNow();
	if (movedTo === null || !(await nothingLeftHere())) {
		move.offered = false;
		return;
	}
	declineMove();
	const to = `${location.pathname}${location.search}`;
	// Without a link to sign in with, the new address still opens, signed out.
	const { url } = await request<{ url: string }>('/api/auth/move', {
		method: 'POST',
		body: { to }
	}).catch(() => ({ url: `${movedTo}${to}` }));
	location.assign(url);
}
