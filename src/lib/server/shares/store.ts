import { and, asc, eq } from 'drizzle-orm';

import type { Role } from '../../core/shared.ts';
import { crossing } from '../../core/shared.ts';
import { tableDef } from '../../core/workspace.ts';
import { normalizeEmail } from '../auth/accounts.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { loadWorkspace } from '../db/records.ts';
import type { User } from '../db/schema.ts';
import { shares } from '../db/schema.ts';
import { grantFor, sharedHome, storedRecord } from './grants.ts';

export type Person = { email: string; role: Role };

const MAX_PEOPLE = 50;

export type Shared =
	{ status: 'added' | 'kept' } | { status: 'refused'; reason: 'self' | 'crossing' | 'many' };

const rowOf = (ownerId: string, table: string, email: string) =>
	and(eq(shares.ownerId, ownerId), eq(shares.tableId, table), eq(shares.email, email));

/** The table's name while the account owns it, undefined for any other. */
export function ownTable(db: Database, ownerId: string, table: string): string | undefined {
	const rec =
		sharedHome(db, ownerId, table) === null ? undefined : storedRecord(db, ownerId, table);
	return rec === undefined ? undefined : tableDef(rec).name;
}

export function peopleOf(db: Database, ownerId: string, table: string): Person[] {
	return db
		.select({ email: shares.email, role: shares.role })
		.from(shares)
		.where(and(eq(shares.ownerId, ownerId), eq(shares.tableId, table)))
		.orderBy(asc(shares.createdAt), asc(shares.email))
		.all();
}

/** Gives an address the table, or changes what it may do there. */
export function share(
	db: Database,
	owner: User,
	table: string,
	{ email: given, role }: Person
): Shared {
	const email = normalizeEmail(given);
	if (email === owner.email) return { status: 'refused', reason: 'self' };
	return db.transaction((tx) => {
		const kept = tx
			.update(shares)
			.set({ role })
			.where(rowOf(owner.id, table, email))
			.returning({ email: shares.email })
			.get();
		if (kept !== undefined) return { status: 'kept' };
		const home = sharedHome(tx, owner.id, table);
		if (home === null || crossing(loadWorkspace(tx, owner.id, home), table) !== null) {
			return { status: 'refused', reason: 'crossing' };
		}
		const people = tx
			.select({ email: shares.email })
			.from(shares)
			.where(and(eq(shares.ownerId, owner.id), eq(shares.tableId, table)))
			.all();
		if (people.length >= MAX_PEOPLE) return { status: 'refused', reason: 'many' };
		tx.insert(shares)
			.values({ ownerId: owner.id, tableId: table, email, role, createdAt: new Date() })
			.run();
		return { status: 'added' };
	}, WRITER);
}

export function unshare(db: Database, ownerId: string, table: string, email: string): void {
	db.delete(shares)
		.where(rowOf(ownerId, table, normalizeEmail(email)))
		.run();
}

/** Drops the share that gives an account the table, whoever owns it. */
export function leave(db: Database, guest: User, table: string): void {
	const grant = grantFor(db, guest.id, table);
	if (grant !== null) unshare(db, grant.ownerId, table, grant.guest);
}
