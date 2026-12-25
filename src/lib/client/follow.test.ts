import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FORMER_ORIGIN, SITE_ORIGIN } from '../site/site.ts';

const stored = new Map<string, string>();
let answers: Record<string, unknown> = {};
let asked: { url: string; token: string | null }[] = [];

beforeEach(() => {
	stored.clear();
	asked = [];
	vi.resetModules();
	vi.stubEnv('APP_BUILD', '1');
	vi.stubEnv('DEFAULT_SERVER', SITE_ORIGIN);
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => stored.set(key, value),
		removeItem: (key: string) => stored.delete(key)
	});
	vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
		const { origin } = new URL(input);
		asked.push({ url: String(input), token: new Headers(init?.headers).get('authorization') });
		const answer = answers[origin];
		return answer === undefined
			? Promise.reject(new TypeError('unreachable'))
			: Promise.resolve(Response.json(answer));
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const me = { id: 'u1', email: 'someone@example.com' };

async function open() {
	const api = await import('./api.ts');
	const { session } = await import('./auth.ts');
	return { api, session };
}

describe('an app installed before the move', () => {
	beforeEach(() => {
		stored.set('torsel.token', 'ts_device');
	});

	it('stays on the address it signed in at, whatever the update starts on', async () => {
		const { api } = await open();

		expect(api.apiBase()).toBe(FORMER_ORIGIN);
		expect(stored.get('torsel.server')).toBe(FORMER_ORIGIN);
	});

	it('moves once the new address knows its token as the same account', async () => {
		answers = {
			[FORMER_ORIGIN]: { user: me, movedTo: SITE_ORIGIN },
			[SITE_ORIGIN]: { user: me }
		};
		const { api, session } = await open();

		expect(await session()).toEqual({ user: me, movedTo: null });
		expect(api.apiBase()).toBe(SITE_ORIGIN);
		expect(stored.get('torsel.server')).toBe(SITE_ORIGIN);
		expect(api.deviceToken()).toBe('ts_device');
		expect(asked.at(-1)).toEqual({
			url: `${SITE_ORIGIN}/api/auth/session`,
			token: 'Bearer ts_device'
		});
	});

	it.each([
		['does not answer', undefined],
		['does not know the token', { user: null }],
		['holds another account', { user: { id: 'u2' } }]
	])('stays, signed in, when the new address %s', async (_, answer) => {
		answers = { [FORMER_ORIGIN]: { user: me, movedTo: SITE_ORIGIN }, [SITE_ORIGIN]: answer };
		const { api, session } = await open();

		expect((await session()).user).toEqual(me);
		expect(api.apiBase()).toBe(FORMER_ORIGIN);
		expect(api.deviceToken()).toBe('ts_device');
	});

	it('never follows to an address it does not ship with', async () => {
		const other = 'https://elsewhere.example';
		answers = { [FORMER_ORIGIN]: { user: me, movedTo: other }, [other]: { user: me } };
		const { api, session } = await open();

		await session();

		expect(api.apiBase()).toBe(FORMER_ORIGIN);
		expect(asked.map(({ url }) => url)).toEqual([`${FORMER_ORIGIN}/api/auth/session`]);
	});
});

it('starts a new install on the new address', async () => {
	const { api } = await open();

	expect(api.apiBase()).toBe(SITE_ORIGIN);
	expect(stored.size).toBe(0);
});

it('leaves a build of another server where it starts', async () => {
	vi.stubEnv('DEFAULT_SERVER', 'https://fork.example');
	stored.set('torsel.token', 'ts_device');
	const { api } = await open();

	expect(api.apiBase()).toBe('https://fork.example');
});
