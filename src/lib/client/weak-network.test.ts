import 'fake-indexeddb/auto';

import { beforeAll, beforeEach, expect, it, vi } from 'vitest';

import type { Rec } from '../core/model.ts';
import { ApiError, OFFLINE, request } from './api.ts';
import { app } from './app.svelte.ts';
import type { Account } from './auth.ts';
import { session } from './auth.ts';
import { flushOutbox } from './images.svelte.ts';
import { me } from './session.svelte.ts';
import { sync, syncNow } from './sync.svelte.ts';

vi.hoisted(() => {
	const same = <T>(value: T): T => value;
	Object.assign(globalThis, {
		$state: Object.assign(same, { raw: same }),
		localStorage: { length: 0, key: () => null, getItem: () => null },
		document: { documentElement: { lang: 'en' }, hidden: false, addEventListener: () => undefined },
		location: { pathname: '/app', origin: 'http://torsel.test' },
		addEventListener: () => undefined
	});
});

vi.mock('./toast.svelte.ts', () => ({ showToast: vi.fn(), keepNotice: vi.fn() }));
vi.mock('./images.svelte.ts', () => ({
	flushOutbox: vi.fn(async () => undefined),
	countOutbox: vi.fn(),
	retryMissing: vi.fn()
}));

let watermark = 0;
const pushes: string[][] = [];

const answer = (): Response => {
	watermark += 1;
	return Response.json({
		now: Date.now(),
		watermark,
		records: [],
		refused: [],
		rejected: [],
		whole: null
	});
};

const taken = async (_: unknown, init?: RequestInit): Promise<Response> => {
	const { push } = JSON.parse(String(init?.body)) as { push: Rec[] };
	pushes.push(push.map(({ id }) => id));
	return answer();
};

/** A network that answers nothing until the request is given up. */
const silent = async (_: unknown, init?: RequestInit): Promise<Response> => {
	const { push } = JSON.parse(String(init?.body ?? '{"push":[]}')) as { push: Rec[] };
	pushes.push(push.map(({ id }) => id));
	return new Promise((_resolve, reject) => {
		init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
	});
};

const server = vi.fn(taken);

let giveUp = new AbortController();
const limits: number[] = [];

beforeAll(async () => {
	vi.stubGlobal('fetch', server);
	vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
		limits.push(ms);
		return giveUp.signal;
	});
	await app.load();
	me.account = { id: 'u', email: 'me@example.com' } as unknown as Account;
});

beforeEach(async () => {
	server.mockImplementation(taken);
	vi.mocked(flushOutbox).mockImplementation(async () => undefined);
	giveUp = new AbortController();
	await syncNow();
	pushes.length = 0;
	limits.length = 0;
});

const type = (id: string): void => {
	app.apply([{ id, kind: 'base', base: id, parent: '', set: { name: id } }], 'Add');
};

it('an answer that can’t be read counts as no network', async () => {
	server.mockImplementation(async () => new Response('{"now":17', { status: 200 }));
	await expect(request('/api/auth/session')).rejects.toMatchObject({ status: OFFLINE });
});

it('an empty answer meant to be empty is not a failure', async () => {
	server.mockImplementation(async () => new Response(null, { status: 204 }));
	await expect(request('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
});

it('the session request is given up after 30 s', async () => {
	server.mockImplementation(silent);
	const asked = session();
	expect(limits).toEqual([30_000]);
	giveUp.abort();
	await expect(asked).rejects.toMatchObject({ status: OFFLINE });
});

it('a sync given up leaves the row to go once, with the next one', async () => {
	server.mockImplementation(silent);
	type('b_late');
	const stuck = syncNow();
	await vi.waitFor(() => expect(pushes).toHaveLength(1));
	expect(limits).toEqual([30_000]);
	giveUp.abort();
	await stuck;
	expect(sync.status).toBe('offline');
	expect(app.pending).toBe(1);

	server.mockImplementation(taken);
	giveUp = new AbortController();
	await syncNow();
	expect(pushes).toEqual([['b_late'], ['b_late']]);
	expect(app.pending).toBe(0);
	expect(app.ws.records.has('b_late')).toBe(true);
});

it.each([
	['never ends', () => new Promise<void>(() => undefined)],
	['fails for lack of network', () => Promise.reject(new ApiError(OFFLINE, 'offline'))]
])('rows go though a photo upload %s', async (_, upload) => {
	vi.mocked(flushOutbox).mockImplementation(upload);
	type(`b_photo_${pushes.length}_${watermark}`);
	await syncNow();
	expect(pushes.flat()).toHaveLength(1);
	expect(app.pending).toBe(0);
});
