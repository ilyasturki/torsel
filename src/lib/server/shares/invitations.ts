import { and, asc, count, eq, isNotNull, isNull } from 'drizzle-orm';

import type { Invitation, ShareState } from '../../core/shared.ts';
import { plainName, sharedTableId } from '../../core/shared.ts';
import { tableDef } from '../../core/workspace.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { openToGuests } from '../db/records.ts';
import type { User } from '../db/schema.ts';
import { shares, users } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';
import { dropUploads } from '../images/store.ts';
import { guestBase, rivalOf, sharedHome, storedRecord } from './grants.ts';

/** Invitations without an answer, from one person to another and from one person. */
export const MAX_WAITING = { pair: 5, owner: 100 };

/** How many a person sees at once: past it the others still open from their mail. */
export const MAX_SEEN = 20;

/** Tables of others an account may hold, under what one sync names (`protocol.ts`). */
const MAX_HELD = 200;

type Waiting = Invitation & { ownerId: string };

function nameOf(tx: Executor, ownerId: string, table: string): string {
	const rec = storedRecord(tx, ownerId, table);
	return rec === undefined ? '' : plainName(tableDef(rec).name);
}

const unanswered = and(isNull(shares.guestId), eq(shares.refused, false));

/** Those of tables their owner still has: one deleted since can't be answered, and holds no place. */
export function waitingFor(tx: Executor, email: string): Waiting[] {
	return tx
		.select({
			ownerId: shares.ownerId,
			owner: users.email,
			table: shares.tableId,
			role: shares.role
		})
		.from(shares)
		.innerJoin(users, eq(users.id, shares.ownerId))
		.where(and(eq(shares.email, email), unanswered))
		.orderBy(asc(shares.createdAt), asc(shares.ownerId))
		.all()
		.flatMap(({ table, ...share }) => {
			const id = guestBase(share.ownerId, table);
			if (id === null || sharedHome(tx, share.ownerId, table) === null) return [];
			return [{ ...share, id, table: nameOf(tx, share.ownerId, table) }];
		});
}

export function waitingOf(tx: Executor, ownerId: string): number {
	return tx
		.select({ table: shares.tableId, count: count() })
		.from(shares)
		.where(and(eq(shares.ownerId, ownerId), unanswered))
		.groupBy(shares.tableId)
		.all()
		.filter(({ table }) => sharedHome(tx, ownerId, table) !== null)
		.reduce((sum, { count: some }) => sum + some, 0);
}

/** The account's own tables that someone else can open. */
export function sharedOutBy(tx: Executor, ownerId: string): string[] {
	return tx
		.selectDistinct({ table: shares.tableId })
		.from(shares)
		.where(and(eq(shares.ownerId, ownerId), isNotNull(shares.guestId)))
		.orderBy(asc(shares.tableId))
		.all()
		.map(({ table }) => table);
}

function mine(tx: Executor, userId: string): User | undefined {
	const user = tx.select().from(users).where(eq(users.id, userId)).get();
	return user?.emailVerifiedAt === null ? undefined : user;
}

export function invitationsOf(tx: Executor, userId: string): Invitation[] {
	const user = mine(tx, userId);
	if (user === undefined) return [];
	const sent = new Map<string, number>();
	return (
		waitingFor(tx, user.email)
			.map((invitation) => {
				const turn = sent.get(invitation.ownerId) ?? 0;
				sent.set(invitation.ownerId, turn + 1);
				return { ...invitation, turn };
			})
			// Each sender's first before anyone's second: one who sends many hides no one else.
			.toSorted((one, other) => one.turn - other.turn)
			.slice(0, MAX_SEEN)
			.map(({ id, owner, table, role }) => ({ id, owner, table, role }))
	);
}

function find(tx: Executor, userId: string, id: string) {
	const table = sharedTableId(id);
	const user = table === null ? undefined : mine(tx, userId);
	if (table === null || user === undefined) return undefined;
	return tx
		.select({ share: shares, owner: users.email })
		.from(shares)
		.innerJoin(users, eq(users.id, shares.ownerId))
		.where(and(eq(shares.email, user.email), eq(shares.tableId, table)))
		.all()
		.find(
			({ share }) =>
				guestBase(share.ownerId, table) === id && sharedHome(tx, share.ownerId, table) !== null
		);
}

/** One invitation of the account's, answered or not. */
export function invitationTo(
	tx: Executor,
	userId: string,
	id: string
): { invitation: Invitation; state: ShareState; table: string } | null {
	const found = find(tx, userId, id);
	if (found === undefined) return null;
	const { share, owner } = found;
	const { ownerId, tableId: table, role } = share;
	return {
		invitation: { id, owner, table: nameOf(tx, ownerId, table), role },
		state: share.guestId === userId ? 'accepted' : share.refused ? 'refused' : 'pending',
		table
	};
}

export const ANSWERS = ['accept', 'refuse', 'wait'] as const;

export type Answered =
	{ status: 'done' | 'gone' | 'full' | 'own' } | { status: 'rival'; owner: string; table: string };

/** The account's word on an invitation; `wait` takes back a refusal. A yes stands until the table is left. */
export function answer(
	db: Database,
	userId: string,
	id: string,
	given: (typeof ANSWERS)[number]
): Answered {
	return db.transaction((tx): Answered => {
		const share = find(tx, userId, id)?.share;
		if (share === undefined) return { status: 'gone' };
		if (share.guestId === userId) return { status: 'done' };
		const { ownerId, tableId: table } = share;
		if (given === 'accept') {
			if (storedRecord(tx, userId, table) !== undefined) return { status: 'own' };
			const rival = rivalOf(tx, userId, ownerId, table);
			if (rival !== null) {
				const owner = tx
					.select({ email: users.email })
					.from(users)
					.where(eq(users.id, rival.ownerId))
					.get();
				return {
					status: 'rival',
					owner: owner?.email ?? '',
					table: nameOf(tx, rival.ownerId, rival.tableId)
				};
			}
			const held = tx
				.select({ count: count() })
				.from(shares)
				.where(eq(shares.guestId, userId))
				.get();
			if ((held?.count ?? 0) >= MAX_HELD) return { status: 'full' };
		}
		tx.update(shares)
			.set({ guestId: given === 'accept' ? userId : null, refused: given === 'refuse' })
			.where(
				and(eq(shares.ownerId, ownerId), eq(shares.tableId, table), eq(shares.email, share.email))
			)
			.run();
		if (given === 'accept' && share.role === 'editor') openToGuests(tx, ownerId, table);
		return { status: 'done' };
	}, WRITER);
}

export function leave(db: Database, userId: string, id: string): void {
	db.transaction((tx) => {
		const share = find(tx, userId, id)?.share;
		if (share?.guestId !== userId) return;
		tx.delete(shares)
			.where(
				and(
					eq(shares.ownerId, share.ownerId),
					eq(shares.tableId, share.tableId),
					eq(shares.guestId, userId)
				)
			)
			.run();
		dropUploads(tx, share.ownerId, userId);
	}, WRITER);
}
