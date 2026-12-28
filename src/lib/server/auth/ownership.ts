import { eq } from 'drizzle-orm';

import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import type { User } from '../db/schema.ts';
import { users } from '../db/schema.ts';
import { findUserByEmail, insertUser, normalizeEmail } from './accounts.ts';

/** `created`: this proof turned a claim into an account, which happens once per user. */
type Proof = { user: User; created: boolean };

// Whoever typed the password of an unproven address may never have read its mail.
const firstProof = () => ({ emailVerifiedAt: new Date(), passwordHash: null });

export function proveAddress(db: Database, userId: string): Proof | null {
	return db.transaction((tx) => {
		const row = tx.select().from(users).where(eq(users.id, userId)).get();
		if (row === undefined) {
			return null;
		}
		if (row.emailVerifiedAt !== null) {
			return { user: row, created: false };
		}

		const user = tx.update(users).set(firstProof()).where(eq(users.id, row.id)).returning().get();

		return { user, created: true };
	}, WRITER);
}

export type GoogleOutcome =
	{ outcome: 'signed-in'; user: User; created: boolean } | { outcome: 'closed' | 'conflict' };

/** Google has verified the address, which is what makes linking it to an existing row safe. */
export function googleAccount(
	db: Database,
	email: string,
	sub: string,
	signUpOpen: boolean
): GoogleOutcome {
	return db.transaction((tx) => {
		const linked = tx.select().from(users).where(eq(users.googleSub, sub)).get();
		if (linked !== undefined) {
			return { outcome: 'signed-in', user: linked, created: false };
		}

		const found = findUserByEmail(tx, email);

		if (found !== undefined) {
			if (found.googleSub !== null) {
				return { outcome: 'conflict' };
			}

			const user = tx
				.update(users)
				.set({ googleSub: sub, ...(found.emailVerifiedAt === null && firstProof()) })
				.where(eq(users.id, found.id))
				.returning()
				.get();
			return { outcome: 'signed-in', user, created: found.emailVerifiedAt === null };
		}

		if (!signUpOpen) {
			return { outcome: 'closed' };
		}

		const user = insertUser(tx, {
			email: normalizeEmail(email),
			googleSub: sub,
			emailVerifiedAt: new Date()
		});
		return { outcome: 'signed-in', user, created: true };
	}, WRITER);
}
