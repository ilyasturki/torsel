import { signInPath } from '../core/return-path.ts';
import { common } from '../i18n/common.ts';
import { shell as words } from '../i18n/shell.ts';
import { request } from './api.ts';
import { app } from './app.svelte.ts';
import { draftKeys, readDraft } from './drafts.ts';
import { countOutbox, outbox } from './images.svelte.ts';
import { holdsUnsent } from './local.ts';
import { me } from './session.svelte.ts';
import { sync, syncNow } from './sync.svelte.ts';

const ANSWERED = 'torsel.moved';
const TOLD = 'torsel.onlyHere';

/** `left`: what Continue found still to save, which keeps the offer up. */
export const move = $state({ offered: false, left: null as string | null, onlyHere: false });

function draftedTables(keys: string[]): string[] {
	const names = keys.map((key) => {
		const [kind, id] = key.split('.');
		const table = kind === 'entry' ? app.ws.view(id)?.table : id;
		return table === undefined ? undefined : app.ws.table(table)?.name;
	});
	return [...new Set(names.filter((name) => name !== undefined))];
}

type EntryDraft = { said?: boolean; edits?: object; texts?: object; filled?: object };

/** A form's draft holding no more than the session or the lift picked in it. */
function onlyPicks(key: string): boolean {
	if (!key.startsWith('entry.')) return false;
	const draft = readDraft<EntryDraft>(key);
	if (draft?.said !== undefined) return !draft.said;
	return Object.keys({ ...draft?.edits, ...draft?.texts, ...draft?.filled }).length === 0;
}

// What only this browser holds would stay behind at the address being left.
async function leftHere(): Promise<string | null> {
	const db = await app.store();
	await countOutbox();
	// An offer is a suggestion nobody typed.
	const typed = draftKeys().filter((key) => !key.startsWith('offer.') && !onlyPicks(key));
	const tables = draftedTables(typed);
	if (tables.length > 0) return words.movedUnsaved(tables.join(', '));
	if (
		typed.length > 0 ||
		db === undefined ||
		app.saveFailed ||
		outbox.waiting > 0 ||
		(await holdsUnsent(db))
	) {
		return words.movedUnsent;
	}
	if (sync.status === 'idle') return null;
	return sync.status === 'offline' ? common.offline : words.movedSyncFailed;
}

export async function considerMove(): Promise<void> {
	if (sync.movedTo === null || localStorage.getItem(ANSWERED) === sync.movedTo || !me.account) {
		return;
	}
	const left = await leftHere();
	if (move.left === null) move.offered = left === null;
	else move.left = left;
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
		move.onlyHere = false;
		return;
	}
	if (localStorage.getItem(TOLD) === sync.movedTo) return;
	if (!app.ws.bases().some((base) => app.ws.tables(base.id).length > 0)) return;
	const db = await app.store();
	// A signed-out store that synced everything is on its account too.
	const synced = (await app.meta('owner')) !== undefined && db && !(await holdsUnsent(db));
	move.onlyHere = !synced && me.account === null;
}

/** Said once: this browser has seen it. */
export function toldOnlyHere(): void {
	if (sync.movedTo !== null) localStorage.setItem(TOLD, sync.movedTo);
}

let declined = 0;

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
	const left = await leftHere();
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
