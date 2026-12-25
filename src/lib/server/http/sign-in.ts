import { error, json } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';

import { returnPath } from '../../core/return-path.ts';
import { takeClaimCookie } from '../auth/claim-cookie.ts';
import type { EmailTokenPurpose } from '../auth/email-tokens.ts';
import { issueEmailToken } from '../auth/email-tokens.ts';
import type { Proof } from '../auth/ownership.ts';
import { proveAddress } from '../auth/ownership.ts';
import { answeringOrigin } from '../config.ts';
import type { Database } from '../db/client.ts';
import { deliver, passwordNoticeMail, signInMail } from '../email.ts';
import { notify } from '../notify.ts';
import { track } from '../track.ts';
import type { Client, Grant } from './grant.ts';
import { grantCredential } from './grant.ts';
import { errors } from '../../i18n/errors.ts';

/** A one-time link that signs a browser in at `origin`, one of this server's own. */
export function signInLink(origin: string, token: string, to: unknown): string {
	const link = new URL('/app/login/link', origin);
	link.searchParams.set('token', token);
	const path = returnPath(to);
	if (path !== null) {
		link.searchParams.set('to', path);
	}
	return link.href;
}

export async function sendSignInMail(
	db: Database,
	{ request, url }: { request: Request; url: URL },
	user: { id: string; email: string },
	purpose: EmailTokenPurpose,
	to: unknown,
	client: Client['kind']
): Promise<void> {
	const { token, code } = issueEmailToken(db, user.id, purpose);
	// A link opens in the browser, signing that in rather than the device and spending the device's code.
	const origin = answeringOrigin(request, url);
	const link = client === 'web' && origin !== null ? signInLink(origin, token, to) : null;
	const delivery = await deliver(signInMail(user.email, purpose, link, code));

	if (delivery === 'failed') {
		error(502, errors.emailNotSent);
	}
}

export function grantResponse(grant: Grant, droppedPassword: boolean): Response {
	return grant.kind === 'web'
		? json({ droppedPassword })
		: json({ token: grant.token, credential: grant.credential, droppedPassword }, { status: 201 });
}

/** Spends the claim, which a web client holds as a cookie and a device sends back itself. */
export function finishProof(
	db: Database,
	event: RequestEvent,
	userId: string,
	client: Client,
	bodyClaim: unknown
): Response | null {
	const cookieClaim = takeClaimCookie(event.cookies);
	const claim = typeof bodyClaim === 'string' ? bodyClaim : cookieClaim;

	const proof: Proof | null = proveAddress(db, userId, claim);
	if (proof === null) {
		return null;
	}

	if (proof.droppedPassword) {
		void deliver(passwordNoticeMail(proof.user.email, 'dropped'));
	}
	if (proof.created) {
		const from = client.kind === 'web' ? 'web' : 'app';
		notify('New user', `Signed up with email from the ${from}: ${proof.user.email}`, ['tada']);
		track('signup', proof.user.id, { method: 'email', client: from });
	}

	return grantResponse(grantCredential(db, proof.user, client, event), proof.droppedPassword);
}
