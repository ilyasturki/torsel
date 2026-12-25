import { eq } from 'drizzle-orm';

import type { Database } from '../db/client.ts';
import type { AuthToken, User } from '../db/schema.ts';
import { authTokens, oauthGrants, users } from '../db/schema.ts';
import { settings } from '../../i18n/settings.ts';
import { olderOrigin } from '../config.ts';
import { envText } from '../env.ts';
import { issueToken, revokeToken } from './accounts.ts';
import { hashToken } from './tokens.ts';

export const SESSION_COOKIE = 'torsel_session';

const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export function webCredentialExpiry(now: Date = new Date()): Date {
	return new Date(now.getTime() + COOKIE_MAX_AGE_SECONDS * 1000);
}

const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export type Credential = { user: User; token: AuthToken };

export type SessionCookieOptions = {
	path: string;
	httpOnly: boolean;
	sameSite: 'lax';
	secure: boolean;
	maxAge: number;
};

// Without ORIGIN, adapter-node calls a request https unless a proxy header says otherwise.
export function secureCookies(request: Request, url: URL): boolean {
	return (olderOrigin(request) ?? envText('ORIGIN', url.origin)).startsWith('https:');
}

export function sessionCookieOptions(request: Request, url: URL): SessionCookieOptions {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: secureCookies(request, url),
		maxAge: COOKIE_MAX_AGE_SECONDS
	};
}

export function bearerToken(request: Request): string | null {
	const [scheme, value] = (request.headers.get('authorization') ?? '').split(' ');
	if (scheme === undefined || scheme.toLowerCase() !== 'bearer') {
		return null;
	}
	if (value === undefined || value === '') {
		return null;
	}

	return value;
}

function touch(db: Database, token: AuthToken, now: Date): void {
	if (token.lastUsedAt !== null && now.getTime() - token.lastUsedAt.getTime() < TOUCH_INTERVAL_MS) {
		return;
	}

	db.update(authTokens).set({ lastUsedAt: now }).where(eq(authTokens.id, token.id)).run();
	if (token.grantId !== null) {
		db.update(oauthGrants).set({ lastUsedAt: now }).where(eq(oauthGrants.id, token.grantId)).run();
	}
}

export function resolveCredential(db: Database, secret: string | null): Credential | null {
	if (secret === null || secret === '') {
		return null;
	}

	const hash = hashToken(secret);

	const row = db
		.select({ user: users, token: authTokens })
		.from(authTokens)
		.innerJoin(users, eq(users.id, authTokens.userId))
		.where(eq(authTokens.tokenHash, hash))
		.get();

	if (row === undefined) {
		return null;
	}

	const now = new Date();
	if (row.token.expiresAt !== null && row.token.expiresAt.getTime() <= now.getTime()) {
		return null;
	}

	touch(db, row.token, now);

	return row;
}

export function startWebSession(
	db: Database,
	userId: string,
	previous: Credential | null
): { token: string; record: AuthToken } {
	if (previous !== null && previous.token.kind === 'web' && previous.user.id === userId) {
		revokeToken(db, userId, previous.token.id);
	}

	return issueToken(db, userId, settings.webToken, 'web', webCredentialExpiry());
}
