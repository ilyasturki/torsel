import { and, asc, eq } from 'drizzle-orm';

import type { Role, ShareState } from '../../core/shared.ts';
import { crossing } from '../../core/shared.ts';
import { tableDef } from '../../core/workspace.ts';
import { normalizeEmail } from '../auth/accounts.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { loadWorkspace, openToGuests } from '../db/records.ts';
import type { User } from '../db/schema.ts';
import { shares, users } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';
import { dropUploads } from '../images/store.ts';
import { guestBase, rivalOf, sharedHome, storedRecord } from './grants.ts';
import { MAX_WAITING, waitingFor, waitingOf } from './invitations.ts';

export type Person = { email: string; role: Role; state: ShareState };

const MAX_PEOPLE = 50;

export type Shared =
	| { status: 'added' }
	| { status: 'refused'; reason: 'self' | 'already' | 'crossing' | 'many' | 'waiting' | 'sent' };

const rowOf = (ownerId: string, table: string, email: string) =>
	and(eq(shares.ownerId, ownerId), eq(shares.tableId, table), eq(shares.email, email));

const stateOf = (share: { guestId: string | null; refused: boolean }): ShareState =>
	share.guestId !== null ? 'accepted' : share.refused ? 'refused' : 'pending';

type Answer = { guestId: string | null; refused: boolean };

const UNDO_MS = 60 * 60 * 1000;
const MAX_REMOVED = 1000;

// What people had answered to the shares just taken back, so that undoing it asks them nothing again.
const removed = new Map<string, Answer & { at: number }>();

const keyOf = (ownerId: string, table: string, email: string): string =>
	JSON.stringify([ownerId, table, email]);

function answered(tx: Executor, ownerId: string, table: string, email: string): Answer {
	const held = removed.get(keyOf(ownerId, table, email));
	if (held === undefined || Date.now() - held.at > UNDO_MS)
		return { guestId: null, refused: false };
	const { guestId, refused } = held;
	const lost =
		guestId !== null &&
		(tx.select().from(users).where(eq(users.id, guestId)).get() === undefined ||
			rivalOf(tx, guestId, ownerId, table) !== null);
	return lost ? { guestId: null, refused: false } : { guestId, refused };
}

/** The table's name while the account owns it and may share it, undefined for any other. */
export function ownTable(db: Database, ownerId: string, table: string): string | undefined {
	const rec =
		sharedHome(db, ownerId, table) === null || guestBase(ownerId, table) === null
			? undefined
			: storedRecord(db, ownerId, table);
	return rec === undefined ? undefined : tableDef(rec).name;
}

export function peopleOf(db: Database, ownerId: string, table: string): Person[] {
	return db
		.select()
		.from(shares)
		.where(and(eq(shares.ownerId, ownerId), eq(shares.tableId, table)))
		.orderBy(asc(shares.createdAt), asc(shares.email))
		.all()
		.map((share) => ({ email: share.email, role: share.role, state: stateOf(share) }));
}

/** Invites `email`. `undo` takes back a removal, with the answer they had given. */
export function share(
	db: Database,
	owner: User,
	table: string,
	{ email: given, role, undo = false }: { email: string; role: Role; undo?: boolean }
): Shared {
	const email = normalizeEmail(given);
	if (email === owner.email) return { status: 'refused', reason: 'self' };
	const shared = db.transaction((tx): Shared => {
		const people = tx
			.select()
			.from(shares)
			.where(and(eq(shares.ownerId, owner.id), eq(shares.tableId, table)))
			.all();
		const held = people.find((person) => person.email === email);
		if (held !== undefined && !held.refused) {
			return { status: 'refused', reason: 'already' };
		}
		const home = sharedHome(tx, owner.id, table);
		if (home === null || crossing(loadWorkspace(tx, owner.id, home), table) !== null) {
			return { status: 'refused', reason: 'crossing' };
		}
		if (held === undefined && people.length >= MAX_PEOPLE) {
			return { status: 'refused', reason: 'many' };
		}
		const answer = undo ? answered(tx, owner.id, table, email) : { guestId: null, refused: false };
		if (stateOf(answer) === 'pending') {
			const mine = waitingFor(tx, email).filter(({ ownerId }) => ownerId === owner.id);
			if (mine.length >= MAX_WAITING.pair) {
				return { status: 'refused', reason: 'waiting' };
			}
			if (waitingOf(tx, owner.id) >= MAX_WAITING.owner) {
				return { status: 'refused', reason: 'sent' };
			}
		}
		const values = { ...answer, role, createdAt: new Date() };
		tx.insert(shares)
			.values({ ownerId: owner.id, tableId: table, email, ...values })
			.onConflictDoUpdate({ target: [shares.ownerId, shares.tableId, shares.email], set: values })
			.run();
		if (answer.guestId !== null && role === 'editor') openToGuests(tx, owner.id, table);
		return { status: 'added' };
	}, WRITER);
	if (shared.status === 'added') removed.delete(keyOf(owner.id, table, email));
	return shared;
}

/** Changes what someone on the list may do; false when they are no longer on it. */
export function giveRole(
	db: Database,
	ownerId: string,
	table: string,
	given: string,
	role: Role
): boolean {
	const email = normalizeEmail(given);
	return db.transaction((tx) => {
		const held = tx
			.update(shares)
			.set({ role })
			.where(rowOf(ownerId, table, email))
			.returning({ guestId: shares.guestId })
			.get();
		if (role === 'editor' && held !== undefined && held.guestId !== null) {
			openToGuests(tx, ownerId, table);
		}
		return held !== undefined;
	}, WRITER);
}

export function unshare(db: Database, ownerId: string, table: string, given: string): void {
	const email = normalizeEmail(given);
	const gone = db.transaction((tx) => {
		const share = tx
			.delete(shares)
			.where(rowOf(ownerId, table, email))
			.returning()
			.get();
		if (share !== undefined && share.guestId !== null) dropUploads(tx, ownerId, share.guestId);
		return share;
	}, WRITER);
	if (gone === undefined || stateOf(gone) === 'pending') return;
	for (const [key, { at }] of removed) {
		if (removed.size < MAX_REMOVED && Date.now() - at <= UNDO_MS) break;
		removed.delete(key);
	}
	const { guestId, refused } = gone;
	removed.set(keyOf(ownerId, table, email), { guestId, refused, at: Date.now() });
}
