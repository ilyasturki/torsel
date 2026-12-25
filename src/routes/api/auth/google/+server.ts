import { randomBytes, timingSafeEqual } from 'node:crypto';

import { redirect } from '@sveltejs/kit';
import type { Cookies, RequestEvent } from '@sveltejs/kit';

import { normalizeEmail } from '#lib/server/auth/accounts.ts';
import { issueLinkToken } from '#lib/server/auth/email-tokens.ts';
import { GOOGLE_PATH, authorizeUrl, fetchProfile } from '#lib/server/auth/google.ts';
import { googleAccount } from '#lib/server/auth/ownership.ts';
import { secureCookies } from '#lib/server/auth/session.ts';
import {
	googleClient,
	olderOrigin,
	olderOrigins,
	signUpOpen,
	siteOrigin
} from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { deliver, passwordNoticeMail } from '#lib/server/email.ts';
import { grantCredential } from '#lib/server/http/grant.ts';
import { signInLink } from '#lib/server/http/sign-in.ts';
import { notify } from '#lib/server/notify.ts';
import { track } from '#lib/server/track.ts';
import { returnPath, returnTarget, signInPath } from '#lib/core/return-path.ts';

import type { RequestHandler } from './$types';

const STATE_COOKIE = 'torsel_google_state';
const RETURN_COOKIE = 'torsel_google_return';
const FROM_COOKIE = 'torsel_google_from';
const ROUND_TRIP_SECONDS = 10 * 60;

function setShortCookie(
	{ cookies, request, url }: RequestEvent,
	name: string,
	value: string
): void {
	cookies.set(name, value, {
		path: GOOGLE_PATH,
		httpOnly: true,
		sameSite: 'lax',
		secure: secureCookies(request, url),
		maxAge: ROUND_TRIP_SECONDS
	});
}

function failed(from: string, path: string | null, reason: 'google' | 'google-closed'): never {
	const back = signInPath(path);
	const refused = `${back}${back.includes('?') ? '&' : '?'}error=${reason}`;
	redirect(303, from + refused, { external: true });
}

function listed(origin: string | null | undefined): string | null {
	return olderOrigins().find((older) => older === origin) ?? null;
}

function takeRoundTrip(cookies: Cookies): {
	state: string | undefined;
	path: string | null;
	from: string | null;
} {
	const taken = {
		state: cookies.get(STATE_COOKIE),
		path: returnPath(cookies.get(RETURN_COOKIE)),
		from: listed(cookies.get(FROM_COOKIE))
	};
	for (const name of [STATE_COOKIE, RETURN_COOKIE, FROM_COOKIE]) {
		cookies.delete(name, { path: GOOGLE_PATH });
	}
	return taken;
}

function sameState(sent: string | null, kept: string | undefined): boolean {
	if (sent === null || kept === undefined || sent.length !== kept.length) {
		return false;
	}
	return timingSafeEqual(Buffer.from(sent), Buffer.from(kept));
}

async function callback(event: RequestEvent, code: string): Promise<never> {
	const { cookies, url } = event;
	const { state: kept, path, from } = takeRoundTrip(cookies);
	const back = from ?? '';

	const client = googleClient(url);
	if (client === null || !sameState(url.searchParams.get('state'), kept)) {
		failed(back, path, 'google');
	}

	const profile = await fetchProfile(client, code).catch((error: unknown) => {
		console.error('google sign-in failed:', error);
		return null;
	});
	if (profile === null) {
		failed(back, path, 'google');
	}

	const db = getDatabase();
	const result = googleAccount(db, normalizeEmail(profile.email), profile.sub, signUpOpen());
	if (result.outcome !== 'signed-in') {
		failed(back, path, result.outcome === 'closed' ? 'google-closed' : 'google');
	}

	if (result.droppedPassword) {
		void deliver(passwordNoticeMail(result.user.email, 'dropped'));
	}
	if (result.created) {
		notify('New user', `Signed up with Google from the web: ${result.user.email}`, ['tada']);
		track('signup', result.user.id, { method: 'google', client: 'web' });
	}

	// Sent here from an older address, this one may be signed in as someone else, who stays.
	const held = event.locals.credential;
	if (from === null || held?.token.kind !== 'web' || held.user.id === result.user.id) {
		grantCredential(db, result.user, { kind: 'web' }, event);
	}
	if (from === null) {
		redirect(303, returnTarget(path));
	}
	// Signed in there too, by a one-time link: rows waiting on the older address can only go up from it.
	redirect(303, signInLink(from, issueLinkToken(db, result.user.id), path), { external: true });
}

export const GET: RequestHandler = (event) => {
	const { cookies, url } = event;
	const code = url.searchParams.get('code');

	if (code !== null) {
		return callback(event, code);
	}
	if (url.searchParams.has('error') || url.searchParams.has('state')) {
		const { path, from } = takeRoundTrip(cookies);
		failed(from ?? '', path, 'google');
	}

	const client = googleClient(url);
	const path = returnPath(url.searchParams.get('to'));
	// Google answers at this site's address, where a state cookie set at an older one is out of reach.
	const origin = siteOrigin(url);
	const older = olderOrigin(event.request);
	if (client !== null && origin !== null && older !== null) {
		const query = new URLSearchParams({ from: older, ...(path !== null && { to: path }) });
		redirect(303, `${origin}${GOOGLE_PATH}?${query}`, { external: true });
	}
	if (client === null) {
		failed('', path, 'google');
	}
	const from = listed(url.searchParams.get('from'));

	const state = randomBytes(32).toString('base64url');
	setShortCookie(event, STATE_COOKIE, state);
	if (path === null) {
		cookies.delete(RETURN_COOKIE, { path: GOOGLE_PATH });
	} else {
		setShortCookie(event, RETURN_COOKIE, path);
	}

	if (from === null) {
		cookies.delete(FROM_COOKIE, { path: GOOGLE_PATH });
	} else {
		setShortCookie(event, FROM_COOKIE, from);
	}

	redirect(303, authorizeUrl(client, state), { external: true });
};
