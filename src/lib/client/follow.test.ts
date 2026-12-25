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
		if (answer === undefined) return Promise.reject(new TypeError('unreachable'));
		return Promise.resolve(answer).then((body) =>
			body instanceof Response ? body : Response.json(body)
		);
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

/** The app killed and started again, on what it stored. */
async function restart() {
	vi.resetModules();
	return open();
}

/** Long enough for every answer already given to be acted on. */
const settled = () => new Promise((done) => setTimeout(done, 20));

function held<T>(): { answer: Promise<T>; give: (value: T) => void } {
	let give: (value: T) => void = () => {};
	const answer = new Promise<T>((done) => (give = done));
	return { answer, give };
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
		await settled();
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
		await settled();
		expect(api.apiBase()).toBe(FORMER_ORIGIN);
		expect(api.deviceToken()).toBe('ts_device');
	});

	it('does not hold its first send behind the new address', { timeout: 1000 }, async () => {
		const slow = held<unknown>();
		answers = { [FORMER_ORIGIN]: { user: me, movedTo: SITE_ORIGIN }, [SITE_ORIGIN]: slow.answer };
		const { api, session } = await open();

		expect((await session()).user).toEqual(me);
		await api.request('/api/sync', { method: 'POST', body: {} });

		expect(asked.at(-1)?.url).toBe(`${FORMER_ORIGIN}/api/sync`);
		slow.give({ user: me });
		await settled();
		expect(api.apiBase()).toBe(SITE_ORIGIN);
	});

	it('changes address only once no write is on its way', async () => {
		answers = { [FORMER_ORIGIN]: { user: me }, [SITE_ORIGIN]: { user: me } };
		const { api, session } = await open();
		const sending = held<unknown>();
		answers[FORMER_ORIGIN] = sending.answer;
		const sent = api.request('/api/sync', { method: 'POST', body: {} });
		answers[FORMER_ORIGIN] = { user: me, movedTo: SITE_ORIGIN };

		await session();
		await settled();
		expect(api.apiBase()).toBe(FORMER_ORIGIN);

		sending.give({});
		await sent;
		expect(api.apiBase()).toBe(SITE_ORIGIN);
		expect(asked.filter(({ url }) => url.endsWith('/api/sync'))).toHaveLength(1);
	});

	it('never follows to an address it does not ship with', async () => {
		const other = 'https://elsewhere.example';
		answers = { [FORMER_ORIGIN]: { user: me, movedTo: other }, [other]: { user: me } };
		const { api, session } = await open();

		await session();
		await settled();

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

describe('the key of a server', () => {
	const other = 'https://elsewhere.example';

	beforeEach(() => {
		stored.set('torsel.server', SITE_ORIGIN);
		stored.set('torsel.token', 'ts_mine');
		answers = { [SITE_ORIGIN]: { user: me }, [other]: { user: null } };
	});

	it('never leaves for another', async () => {
		const { api, session } = await open();

		expect(api.setApiBase(other)).toBe(true);
		await session();
		await api.request('/api/auth/config');
		await (await restart()).session();

		const there = asked.filter(({ url }) => url.startsWith(other));
		expect(there.map(({ token }) => token)).toEqual([null, null, null]);
	});

	it('waits for the app to come back to its own', async () => {
		const { api, session } = await open();

		api.setApiBase(other);
		await session();
		const there = await restart();
		expect(there.api.deviceToken()).toBeNull();
		there.api.setDeviceToken('ts_theirs');
		expect(there.api.setApiBase(SITE_ORIGIN)).toBe(true);
		const back = await restart();

		expect(back.api.deviceToken()).toBe('ts_mine');
		back.api.setApiBase(other);
		expect((await restart()).api.deviceToken()).toBe('ts_theirs');
	});

	it.each([
		[SITE_ORIGIN, FORMER_ORIGIN],
		[FORMER_ORIGIN, SITE_ORIGIN]
	])('goes from %s to %s, which the app knows as one server', async (from, to) => {
		stored.set('torsel.server', from);
		const { api } = await open();

		expect(api.setApiBase(to)).toBe(false);

		expect(api.deviceToken()).toBe('ts_mine');
	});

	it('is not sent to the app’s address on another server’s word that it moved there', async () => {
		stored.set('torsel.server', other);
		answers[other] = { user: me, movedTo: SITE_ORIGIN };
		const { api, session } = await open();

		await session();
		await settled();

		expect(asked.map(({ url }) => url)).toEqual([`${other}/api/auth/session`]);
		expect(api.apiBase()).toBe(other);
	});

	it('is not dropped by a refusal the server left answers late', async () => {
		const late = held<Response>();
		answers[other] = late.answer;
		stored.set('torsel.server', other);
		const { api } = await open();
		const refused = api.request('/api/sync', { method: 'POST', body: {} });

		api.setApiBase(SITE_ORIGIN);
		api.setDeviceToken('ts_next');
		late.give(Response.json({}, { status: 401 }));

		await expect(refused).rejects.toMatchObject({ status: 401 });
		expect(api.deviceToken()).toBe('ts_next');
	});

	it('is forgotten with the device’s data', async () => {
		const { api } = await open();
		api.setApiBase(other);

		api.forgetKeys();
		api.setApiBase(SITE_ORIGIN);

		expect((await restart()).api.deviceToken()).toBeNull();
	});
});
