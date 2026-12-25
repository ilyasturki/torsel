import { isHttpError } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { issueLinkToken } from '#lib/server/auth/email-tokens.ts';
import { resolveCredential, SESSION_COOKIE } from '#lib/server/auth/session.ts';
import type { Database } from '#lib/server/db/client.ts';
import { createDatabase } from '#lib/server/db/client.ts';
import { runMigrations } from '#lib/server/db/migrate.ts';
import { users } from '#lib/server/db/schema.ts';

import { POST } from './+server.ts';

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock('#lib/server/db/client.ts', async (original) => ({
	...(await original<typeof import('#lib/server/db/client.ts')>()),
	getDatabase: () => shared.db
}));

let db: Database;

beforeEach(() => {
	db = createDatabase(':memory:');
	shared.db = db;
	runMigrations(db);
	db.insert(users)
		.values([
			{ id: 'me', email: 'me@example.com', createdAt: new Date(), passwordHash: 'planted' },
			{ id: 'other', email: 'other@example.com', createdAt: new Date() }
		])
		.run();
});

afterEach(() => {
	vi.useRealTimers();
	db.$client.close();
});

async function open(body: Record<string, unknown>, signedIn: string | null = null) {
	let session = '';
	try {
		const response = await POST({
			request: new Request('http://torsel.test/api/auth/verify-link', {
				method: 'POST',
				body: JSON.stringify(body)
			}),
			url: new URL('http://torsel.test/api/auth/verify-link'),
			cookies: {
				get: () => undefined,
				set: (name: string, value: string) => {
					if (name === SESSION_COOKIE) session = value;
				},
				delete: () => {}
			},
			locals: {
				credential: signedIn === null ? null : { user: { id: signedIn, email: signedIn } }
			}
		} as unknown as Parameters<typeof POST>[0]);
		return { status: response.status, body: await response.json(), session };
	} catch (thrown) {
		if (!isHttpError(thrown)) throw thrown;
		return { status: thrown.status, body: thrown.body, session };
	}
}

const mine = 'a'.repeat(32);

describe('a sign-in link whose answer was lost', () => {
	it('answers the browser that opened it again, the same way, for a minute', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const token = issueLinkToken(db, 'me');
		const first = await open({ token, attempt: mine });
		expect(first).toMatchObject({ status: 200, body: { droppedPassword: true } });

		vi.advanceTimersByTime(59_000);
		const again = await open({ token, attempt: mine });

		expect(again).toMatchObject({ status: 200, body: { droppedPassword: true } });
		expect(resolveCredential(db, again.session)?.user.id).toBe('me');
	});

	it.each([
		['with the link alone', {}],
		['from another browser', { attempt: 'b'.repeat(32) }],
		['with a value too short to be random', { attempt: 'a' }]
	])('is refused %s', async (_, sent) => {
		const token = issueLinkToken(db, 'me');
		await open({ token, attempt: mine });

		expect(await open({ token, ...sent })).toMatchObject({ status: 401, session: '' });
	});

	it('is refused after a minute', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const token = issueLinkToken(db, 'me');
		await open({ token, attempt: mine });
		vi.advanceTimersByTime(60_001);

		expect(await open({ token, attempt: mine })).toMatchObject({ status: 401, session: '' });
	});

	it('cannot be repeated when first opened without a value', async () => {
		const token = issueLinkToken(db, 'me');
		await open({ token });

		expect(await open({ token, attempt: mine })).toMatchObject({ status: 401, session: '' });
	});

	it('still never replaces the session of another account', async () => {
		const token = issueLinkToken(db, 'me');
		await open({ token, attempt: mine });

		expect(await open({ token, attempt: mine }, 'other')).toMatchObject({
			status: 409,
			session: ''
		});
	});
});
