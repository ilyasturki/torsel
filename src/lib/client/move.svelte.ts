import { blank, sameValue } from '../core/entry.ts';
import type { FieldDef, Value } from '../core/model.ts';
import { signInPath } from '../core/return-path.ts';
import { common } from '../i18n/common.ts';
import { shell as words } from '../i18n/shell.ts';
import { request } from './api.ts';
import { app } from './app.svelte.ts';
import { draftKeys, readDraft } from './drafts.ts';
import { editText, readValue } from './format.ts';
import { countOutbox, outbox } from './images.svelte.ts';
import { holdsUnsent } from './local.ts';
import { me } from './session.svelte.ts';
import { sync, syncNow } from './sync.svelte.ts';

const ANSWERED = 'torsel.moved';
const TOLD = 'torsel.onlyHere';

/** `left`: what Continue found still to save, which keeps the offer up. */
export const move = $state({ offered: false, left: null as string | null, onlyHere: false });

type Drafted = {
	edits?: Record<string, Value>;
	texts?: Record<string, string>;
	filled?: Record<string, Value>;
	values?: Record<string, Value>;
	text?: string;
	row?: string;
	field?: string;
	value?: Value;
	/** A form's: whether it holds more than the picks a new row starts from. */
	said?: boolean;
};

/** The table a draft would still miss: none once it is gone, or nothing typed remains. */
function draftedTable(key: string): string | undefined {
	const [kind, id, part] = key.split('.');
	const draft = readDraft<Drafted>(key);
	if (draft === null) return undefined;
	const view = kind === 'entry' || kind === 'offer' ? app.ws.view(id) : undefined;
	const row = kind === 'offer' && view === undefined ? app.ws.live(id) : undefined;
	const table = app.ws.table(view?.table ?? row?.parent ?? id);
	if (table === undefined) return undefined;
	const typed = {
		entry: () =>
			draft.said ??
			[draft.edits, draft.texts, draft.filled].some((part) =>
				Object.values(part ?? {}).some((value) => !blank(value))
			),
		row: () => part === '' || app.ws.live(part) !== undefined,
		grid: () =>
			(draft.row === '' || app.ws.live(draft.row ?? '') !== undefined) &&
			app.ws.field(draft.field ?? '') !== undefined,
		offer: () => offered(draft, app.ws.field(part), row?.data[part])
	}[kind];
	return typed?.() ? table.id : undefined;
}

/** A typed text set aside, unless the value has since caught up with it. */
function offered(offer: Drafted, field: FieldDef | undefined, kept: Value | undefined): boolean {
	if (field === undefined || !offer.text?.trim()) return false;
	if (kept === undefined) return true;
	const value = offer.value === undefined ? readValue(field, offer.text) : offer.value;
	return !sameValue(value, kept) && offer.text !== editText(field, kept);
}

/** Texts set aside don't hold the offer back: Continue says where they are. */
async function leftHere(aside: boolean): Promise<string | null> {
	const db = await app.store();
	await countOutbox();
	const tables = [
		...new Set(
			draftKeys()
				.filter((key) => aside || !key.startsWith('offer.'))
				.map(draftedTable)
				.filter((id) => id !== undefined)
		)
	];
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
	const aside = move.left !== null;
	const left = await leftHere(aside);
	if (move.left === null) move.offered = left === null;
	// Begun before Continue, it did not look at texts set aside: it has nothing to say.
	else if (aside) move.left = left;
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
	await countOutbox();
	// A signed-out store that synced everything is on its account too.
	const synced =
		(await app.meta('owner')) !== undefined &&
		db &&
		outbox.waiting === 0 &&
		!(await holdsUnsent(db));
	move.onlyHere = !synced && me.account === null;
}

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
