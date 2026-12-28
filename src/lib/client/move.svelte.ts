import { signInPath } from '../core/return-path.ts';
import { common } from '../i18n/common.ts';
import { shell as words } from '../i18n/shell.ts';
import { request } from './api.ts';
import { app } from './app.svelte.ts';
import { draftKeys } from './drafts.ts';
import { countOutbox, outbox } from './images.svelte.ts';
import { holdsUnsent } from './local.ts';
import { me } from './session.svelte.ts';
import { shell } from './shell.svelte.ts';
import { sync, syncNow } from './sync.svelte.ts';
import { typedTables } from './typed.ts';

const ANSWERED = 'torsel.moved';
const TOLD = 'torsel.onlyHere';

let declined = 0;

/** `left`: what is still to save, which keeps the offer up. `draft`: the row sheet it sits in. */
export const move = $state({
	offered: false,
	left: null as string | null,
	draft: null as string | null,
	onlyHere: null as string | null
});

/** Texts set aside don't hold the offer back: Continue says where they are. */
async function leftHere(aside: boolean): Promise<string | null> {
	const db = await app.store();
	await countOutbox();
	const keys = draftKeys().filter((key) => aside || !key.startsWith('offer.'));
	const tables = [...new Set(typedTables(app.ws, keys))];
	move.draft =
		keys.find((key) => key.startsWith('row.') && typedTables(app.ws, [key]).length > 0) ?? null;
	if (tables.length > 0) {
		return words.movedUnsaved(tables.map((id) => app.ws.table(id)?.name).join(', '));
	}
	if (db === undefined || app.saveFailed || outbox.waiting > 0 || (await holdsUnsent(db))) {
		return words.movedUnsent;
	}
	if (sync.status === 'idle') return null;
	return sync.status === 'offline' ? common.offline : words.movedSyncFailed;
}

export async function considerMove(): Promise<void> {
	if (sync.movedTo === null || localStorage.getItem(ANSWERED) === sync.movedTo || !me.account) {
		return;
	}
	const before = declined;
	const aside = move.left !== null;
	const left = await leftHere(aside);
	if (declined !== before) return;
	if (move.left !== null) {
		// Begun before Continue, it did not look at texts set aside: it has nothing to say.
		if (aside) move.left = left;
		return;
	}
	// A closed sheet's draft would otherwise hold the offer back for good, with nothing said.
	const closed = move.draft !== null && !shell.newRow && shell.rowSheets.length === 0;
	move.offered = left === null || closed;
	move.left = closed ? left : null;
}

/** A change takes the offer back until it is up, unless Continue is waiting on it. */
export function retractMove(): void {
	if (move.left !== null && me.account) return;
	move.offered = false;
	move.left = null;
}

/** Signed out at an address being left: tables no account has would seem lost at the new one. */
export async function considerOnlyHere(): Promise<void> {
	if (sync.movedTo === null || me.account !== null) {
		move.onlyHere = null;
		return;
	}
	if (localStorage.getItem(TOLD) === sync.movedTo) return;
	if (!app.ws.bases().some((base) => app.ws.tables(base.id).length > 0)) return;
	const db = await app.store();
	await countOutbox();
	const owned = (await app.meta('owner')) !== undefined && db !== undefined;
	// A signed-out store that synced everything is on its account too.
	const synced = owned && outbox.waiting === 0 && !(await holdsUnsent(db!));
	if (synced || me.account !== null) move.onlyHere = null;
	// An account's store has its tables there already: only what was not sent is here alone.
	else if (owned) {
		move.onlyHere = words.changesOnlyHere(Math.max(1, app.pending + outbox.waiting));
	} else move.onlyHere = app.pending > 0 ? words.tablesOnlyHere : null;
}

export function toldOnlyHere(): void {
	if (sync.movedTo !== null) localStorage.setItem(TOLD, sync.movedTo);
}

/** Offered once: taken or closed, this browser is not asked again. */
export function declineMove(): void {
	declined += 1;
	if (sync.movedTo !== null) localStorage.setItem(ANSWERED, sync.movedTo);
	move.offered = false;
	move.left = null;
}

export async function followMove(): Promise<void> {
	const { movedTo } = sync;
	const before = declined;
	await syncNow();
	if (movedTo === null || !me.account) {
		move.offered = false;
		return;
	}
	const left = await leftHere(true);
	// Closed, or already followed, while this one waited.
	if (declined !== before) return;
	if (left !== null) {
		// The sync just asked for may have taken the offer back meanwhile.
		move.offered = true;
		move.left = left;
		return;
	}
	declineMove();
	const to = `${location.pathname}${location.search}`;
	// Without a link to sign in with, the new address asks for a sign-in, then shows this screen.
	const { url } = await request<{ url: string }>('/api/auth/move', {
		method: 'POST',
		body: { to }
	}).catch(() => ({ url: `${movedTo}${signInPath(to)}` }));
	location.assign(url);
}
