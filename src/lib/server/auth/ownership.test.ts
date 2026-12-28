import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { users } from '../db/schema.ts';
import { createUser, findUserByEmail, insertUser } from './accounts.ts';
import { googleAccount, proveAddress } from './ownership.ts';

let db: Database;
const EMAIL = 'me@example.com';
const HASH = 'scrypt$1024$8$1$c2FsdA==$a2V5';

beforeEach(() => {
	db = createDatabase(':memory:');
	runMigrations(db);
});

afterEach(() => {
	db.$client.close();
});

/** An account that signed up with a password and never read its mail. */
function unproven(): string {
	const { id } = insertUser(db, { email: EMAIL });
	db.update(users).set({ passwordHash: HASH }).where(eq(users.id, id)).run();
	return id;
}

describe('proveAddress', () => {
	it('confirms the address and drops the password nobody proved was the owner’s', () => {
		const userId = unproven();

		const proof = proveAddress(db, userId);

		expect(proof?.user.emailVerifiedAt).not.toBeNull();
		expect(findUserByEmail(db, EMAIL)).toMatchObject({ id: userId, passwordHash: null });
	});

	it('leaves the password of an address already proven', () => {
		const userId = unproven();
		db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId)).run();

		proveAddress(db, userId);

		expect(findUserByEmail(db, EMAIL)?.passwordHash).toBe(HASH);
	});

	it('counts an account as created on its first proof only', () => {
		const userId = unproven();

		expect(proveAddress(db, userId)?.created).toBe(true);
		expect(proveAddress(db, userId)?.created).toBe(false);
	});

	it('answers null for a deleted user', () => {
		expect(proveAddress(db, 'gone')).toBeNull();
	});
});

describe('googleAccount', () => {
	it('creates a verified account with no password while sign-up is open', async () => {
		const result = googleAccount(db, EMAIL, 'g1', true);

		if (result.outcome !== 'signed-in') {
			throw new Error('expected a sign-in');
		}
		expect(result.user.emailVerifiedAt).not.toBeNull();
		expect(result.user.passwordHash).toBeNull();
		expect(result.user.googleSub).toBe('g1');
		expect(result.created).toBe(true);
	});

	it('creates nothing on a second Google sign-in', () => {
		googleAccount(db, EMAIL, 'g1', true);
		const again = googleAccount(db, EMAIL, 'g1', true);

		expect(again.outcome === 'signed-in' && again.created).toBe(false);
	});

	it('creates nothing while sign-up is closed', () => {
		expect(googleAccount(db, EMAIL, 'g1', false).outcome).toBe('closed');
		expect(findUserByEmail(db, EMAIL)).toBeUndefined();
	});

	it('links an existing account even while sign-up is closed', () => {
		const owner = createUser(db, EMAIL);

		const result = googleAccount(db, EMAIL, 'g1', false);

		expect(result).toMatchObject({ outcome: 'signed-in', user: { id: owner.id } });
	});

	it('confirms an unproven account and drops its password', () => {
		const userId = unproven();

		expect(googleAccount(db, EMAIL, 'g1', true)).toMatchObject({
			outcome: 'signed-in',
			user: { id: userId },
			created: true
		});
		expect(findUserByEmail(db, EMAIL)?.passwordHash).toBeNull();
	});

	it('leaves the password of a proven account it links', () => {
		const userId = unproven();
		db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId)).run();

		googleAccount(db, EMAIL, 'g1', true);

		expect(findUserByEmail(db, EMAIL)?.passwordHash).toBe(HASH);
	});

	it('refuses a second Google identity on an address already linked to another', () => {
		const first = googleAccount(db, EMAIL, 'g1', true);
		const second = googleAccount(db, EMAIL, 'g2', true);

		expect(second).toEqual({ outcome: 'conflict' });
		expect(first).toMatchObject({ outcome: 'signed-in' });
		expect(findUserByEmail(db, EMAIL)?.googleSub).toBe('g1');
	});

	it('finds a linked account by its sub after the address changed', () => {
		const first = googleAccount(db, EMAIL, 'g1', true);
		const again = googleAccount(db, 'renamed@example.com', 'g1', false);

		expect(again).toMatchObject({ outcome: 'signed-in' });
		expect(first).toMatchObject({ outcome: 'signed-in' });
		if (again.outcome === 'signed-in' && first.outcome === 'signed-in') {
			expect(again.user.id).toBe(first.user.id);
		}
	});
});
