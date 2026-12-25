import type { LinkMode } from '../core/links.ts';
import { shell as words } from '../i18n/shell.ts';
import {
	ANSWER_WAIT_MS,
	DEFAULT_SERVER,
	accountAt,
	apiBase,
	deviceToken,
	request,
	sameServer,
	setApiBase,
	setDeviceToken,
	takeOwner,
	whenNoWrite
} from './api.ts';

export type Account = {
	id: string;
	email: string;
	createdAt: number;
	hasPassword: boolean;
	/** Absent from a server older than the setting. */
	links?: LinkMode;
};

export type PublicToken = {
	id: string;
	label: string;
	kind: 'web' | 'device' | 'api' | 'oauth';
	access: 'read' | 'write';
	prefix: string;
	createdAt: number;
	lastUsedAt: number | null;
	expiresAt: number | null;
	current: boolean;
};

export type AuthConfig = {
	signUp: boolean;
	google: boolean;
	emailDelivers: boolean;
	/** Agents can connect by signing in, with no token to copy. */
	oauth: boolean;
};

export type Lookup = {
	exists: boolean;
	verified: boolean;
	hasPassword: boolean;
	hasGoogle: boolean;
};

type Proof = { droppedPassword: boolean; token?: string };

function clientFields(): Record<string, string> {
	return import.meta.env.APP_BUILD
		? { client: 'device', label: words.androidToken }
		: { client: 'web' };
}

/** `from`: a key answered by a server since left is not kept for the next one. */
function adopt<T extends { token?: string }>(from: string | null, answer: T): T {
	if (answer.token !== undefined && sameServer(from, apiBase())) {
		setDeviceToken(answer.token);
	}
	return answer;
}

/** `movedTo`: the server's new address, told to a web page still on a former one. */
export async function session(): Promise<{ user: Account | null; movedTo: string | null }> {
	const sent = deviceToken();
	const {
		user,
		movedTo = null,
		takesOwner = false
	} = await request<{ user: Account | null; movedTo?: string; takesOwner?: boolean }>(
		'/api/auth/session',
		{ timeout: ANSWER_WAIT_MS }
	);
	// A key stored for this server since the address changed was not asked about.
	if (user === null && sent !== null && sent === deviceToken()) {
		setDeviceToken(null);
	}
	takeOwner(takesOwner);
	// Not awaited: the first send does not wait for the new address.
	if (import.meta.env.APP_BUILD && user !== null && movedTo !== null) {
		void followServer(movedTo, user.id);
	}
	return { user, movedTo: import.meta.env.APP_BUILD ? null : movedTo };
}

/** Only to the address the app ships with, between its own, once it knows this token as the same account. */
async function followServer(to: string, userId: string): Promise<void> {
	const from = apiBase();
	const token = deviceToken();
	if (to !== DEFAULT_SERVER || !sameServer(from, to) || (await accountAt(to)) !== userId) {
		return;
	}
	whenNoWrite(() => {
		// Signed out or sent elsewhere while this was asked.
		if (apiBase() === from && deviceToken() === token) {
			setApiBase(to);
		}
	});
}

export async function authConfig(): Promise<AuthConfig> {
	return request<AuthConfig>('/api/auth/config');
}

export async function lookup(email: string): Promise<Lookup> {
	return request<Lookup>('/api/auth/lookup', { method: 'POST', body: { email } });
}

export async function login(email: string, password: string): Promise<void> {
	const from = apiBase();
	const answer = await request<{ token?: string } | undefined>('/api/auth/login', {
		method: 'POST',
		body: { email, password, ...clientFields() }
	});
	if (answer !== undefined) {
		adopt(from, answer);
	}
}

export async function signUp(
	email: string,
	password: string,
	to: string | null
): Promise<string | null> {
	const { claim } = await request<{ claim?: string }>('/api/auth/signup', {
		method: 'POST',
		body: { email, password, to, ...clientFields() }
	});
	return claim ?? null;
}

export async function requestSignInMail(email: string, to: string | null): Promise<void> {
	await request<unknown>('/api/auth/login-link', {
		method: 'POST',
		body: { email, to, ...clientFields() }
	});
}

export async function verifyCode(
	email: string,
	code: string,
	claim: string | null
): Promise<Proof> {
	return adopt(
		apiBase(),
		await request<Proof>('/api/auth/verify-code', {
			method: 'POST',
			body: { email, code, ...(claim === null ? {} : { claim }), ...clientFields() }
		})
	);
}

const ATTEMPT_KEY = 'torsel.attempt';

/** Kept through a reload: the server takes a spent link again only with it. */
function linkAttempt(): string {
	let attempt = sessionStorage.getItem(ATTEMPT_KEY);
	if (attempt === null) {
		// Not `randomUUID`, which a page served over plain http lacks.
		const bytes = crypto.getRandomValues(new Uint8Array(24));
		attempt = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
		sessionStorage.setItem(ATTEMPT_KEY, attempt);
	}
	return attempt;
}

export async function verifyLink(token: string): Promise<Proof> {
	const body = { token, attempt: linkAttempt() };
	return request<Proof>('/api/auth/verify-link', { method: 'POST', body });
}

export async function setPassword(password: string): Promise<void> {
	await request<unknown>('/api/auth/password', { method: 'POST', body: { password } });
}

export async function setLinkMode(mode: LinkMode): Promise<void> {
	await request<undefined>('/api/ai/links', { method: 'PUT', body: { mode } });
}

export async function logout(): Promise<void> {
	try {
		await request<undefined>('/api/auth/logout', { method: 'POST' });
	} finally {
		setDeviceToken(null);
	}
}

export async function listTokens(): Promise<PublicToken[]> {
	return request<PublicToken[]>('/api/auth/tokens');
}

export async function createToken(
	label: string,
	access: PublicToken['access'],
	expiresInDays: number | null
): Promise<{ token: string; credential: PublicToken }> {
	return request('/api/auth/tokens', {
		method: 'POST',
		body: { label, access, expiresInDays }
	});
}

export async function revokeToken(id: string): Promise<void> {
	await request<undefined>(`/api/auth/tokens/${id}`, { method: 'DELETE' });
}

export type ConnectedApp = {
	id: string;
	clientName: string;
	clientHost: string | null;
	access: 'read' | 'write';
	createdAt: number;
	lastUsedAt: number | null;
};

export async function listConnectedApps(): Promise<ConnectedApp[]> {
	return request<ConnectedApp[]>('/api/oauth/grants');
}

export async function disconnectApp(id: string): Promise<void> {
	await request<undefined>(`/api/oauth/grants/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type PendingAuthorization = {
	clientName: string;
	clientHost: string | null;
	redirectHost: string;
	loopbackOnly: boolean;
	access: 'read' | 'write';
	email: string;
};

export async function pendingAuthorization(id: string): Promise<PendingAuthorization> {
	return request<PendingAuthorization>(`/api/oauth/requests/${encodeURIComponent(id)}`);
}

/** The person's answer; the browser then goes back to the app with it. */
export async function answerAuthorization(
	id: string,
	allow: boolean,
	access: 'read' | 'write'
): Promise<string> {
	const { redirect } = await request<{ redirect: string }>(
		`/api/oauth/requests/${encodeURIComponent(id)}`,
		{ method: 'POST', body: { allow, access } }
	);
	return redirect;
}
