import 'fake-indexeddb/auto';

import { beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { updateRecord } from '../core/actions.ts';
import type { Rec } from '../core/model.ts';
import type { SharedTable } from '../core/protocol.ts';
import type { Role } from '../core/shared.ts';
import { sharedBase } from '../core/shared.ts';
import { ApiError, OFFLINE, request } from './api.ts';
import { app } from './app.svelte.ts';
import type { Account } from './auth.ts';
import { me } from './session.svelte.ts';
import { leaving, syncNow } from './sync.svelte.ts';
import { keepNotice, showToast } from './toast.svelte.ts';

const page = vi.hoisted(() => {
	const same = <T>(value: T): T => value;
	const localStorage = { length: 0, key: () => null, getItem: () => null };
	const waiting = new Set<() => void>();
	const document = {
		documentElement: { lang: 'en' },
		hidden: false,
		addEventListener: (_: string, run: () => void) => waiting.add(run)
	};
	Object.assign(globalThis, {
		$state: Object.assign(same, { raw: same }),
		localStorage,
		document,
		location: { pathname: '/app' },
		addEventListener: () => undefined
	});
	const show = (): void => {
		document.hidden = false;
		for (const run of waiting) run();
		waiting.clear();
	};
	return { document, show };
});

vi.mock('./api.ts', async (original) => ({ ...(await original<object>()), request: vi.fn() }));
vi.mock('./toast.svelte.ts', () => ({ showToast: vi.fn(), keepNotice: vi.fn() }));
vi.mock('./images.svelte.ts', () => ({
	flushOutbox: vi.fn(async () => undefined),
	countOutbox: vi.fn(),
	retryMissing: vi.fn()
}));

const ALPHA = 's_alpha_0123456789ab';
const BETA = 's_beta_0123456789ab';
const AT = '001797948983802-0000-owner';

let watermark = 0;

function shared(base: string, role: Role, whole = false): SharedTable {
	const name = base === ALPHA ? 'alpha' : 'beta';
	const rec = (id: string, kind: Rec['kind'], parent: string, data: Rec['data']): Rec => ({
		id,
		kind,
		base,
		parent,
		data,
		clocks: Object.fromEntries(Object.keys(data).map((key) => [key, AT]))
	});
	const table = `t_${name}`;
	const records = [
		rec(table, 'table', base, { name }),
		rec(`f_${name}`, 'field', table, { name: 'Name', type: 'text', order: 0 }),
		rec(`r_${name}`, 'row', table, { _at: 1, [`f_${name}`]: 'x' })
	];
	watermark += 1;
	return {
		table,
		base: sharedBase(base, 'owner@example.com', role),
		changes: { watermark, records: whole ? records : [], whole }
	} as SharedTable;
}

const answer = (tables: SharedTable[]) => {
	watermark += 1;
	return {
		now: Date.now(),
		watermark,
		records: [],
		refused: [],
		rejected: [],
		whole: null,
		shared: tables
	};
};

const said = () => vi.mocked(keepNotice).mock.calls.map(([text]) => text);
const passing = () => vi.mocked(showToast).mock.calls.map(([text]) => text);
const editAlpha = () => app.apply(updateRecord(app.ws, 'r_alpha', { f_alpha: 'offline' }), 'Edit');

beforeAll(async () => {
	await app.load();
	me.account = { id: 'u', email: 'guest@example.com' } as unknown as Account;
});

beforeEach(async () => {
	vi.mocked(showToast).mockClear();
	vi.mocked(keepNotice).mockClear();
	vi.mocked(request).mockReset();
	vi.mocked(request).mockResolvedValue(
		answer([shared(ALPHA, 'editor', true), shared(BETA, 'editor', true)])
	);
	await syncNow();
});

it('a loss is said though the network goes before the exchange ends', async () => {
	editAlpha();
	vi.mocked(request)
		.mockImplementationOnce(async () => {
			const set = { name: 'Mine' };
			app.apply([{ id: 'b_own', kind: 'base', base: 'b_own', parent: '', set }], 'Add');
			return answer([shared(BETA, 'editor')]);
		})
		.mockRejectedValue(new ApiError(OFFLINE, 'offline'));
	await syncNow();
	expect(said()).toEqual([
		'“alpha” is no longer shared with you. 1 change made here couldn’t be sent.'
	]);
});

it('losses met while the page is hidden are all said once it shows', async () => {
	page.document.hidden = true;
	editAlpha();
	vi.mocked(request).mockResolvedValue(answer([shared(BETA, 'editor')]));
	await syncNow();
	vi.mocked(request).mockResolvedValue(answer([shared(BETA, 'viewer')]));
	await syncNow();
	expect(said()).toEqual([]);
	page.show();
	expect(said()).toEqual([
		'“alpha” is no longer shared with you. 1 change made here couldn’t be sent. You can now only view “beta”.'
	]);
});

it.each([
	['removed by the owner', false, '“alpha” is no longer shared with you.'],
	['left by the person', true, 'You left “alpha”.']
])('a table %s, with nothing typed lost, is said in passing', async (_, self, text) => {
	if (self) leaving.add(ALPHA);
	vi.mocked(request).mockResolvedValue(answer([shared(BETA, 'editor')]));
	await syncNow();
	expect(passing()).toEqual([text]);
	expect(said()).toEqual([]);
});
