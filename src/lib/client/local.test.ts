import 'fake-indexeddb/auto';

import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ImageRef } from '../core/images.ts';
import type { Rec } from '../core/model.ts';
import type { Decision, LocalDb, Stored } from './local.ts';
import {
	decisionKey,
	dropImages,
	erase,
	eraseIfOrdered,
	forgetDecisions,
	handOver,
	keepImage,
	markOutbox,
	openLocal,
	orderErase,
	readDecisions,
	readImage,
	readMeta,
	readOutbox,
	readShares,
	readWritten,
	rewriteStoredOff,
	save,
	sent,
	shareKey
} from './local.ts';

let db: LocalDb;
let opened = 0;

const poster: ImageRef = { id: 'a'.repeat(64), type: 'image/jpeg', w: 2, h: 3, size: 1 };

function entry(id: string, dirty: boolean, data: unknown = {}): Stored {
	return { id, dirty, rec: { id, data } as Rec };
}

const records = async (): Promise<string[]> => (await db.getAllKeys('records')).map(String);

beforeEach(async () => {
	opened += 1;
	db = await openLocal(`test-${opened}`);
});

describe('save', () => {
	it('stores records and meta together', async () => {
		await save(db, [entry('a', true)], { history: { undo: [], redo: [] } });

		expect(await records()).toEqual(['a']);
		expect(await readMeta(db, 'history')).toEqual({ undo: [], redo: [] });
	});

	it('stores nothing when one entry can’t be stored', async () => {
		const uncloneable = entry('b', true, { value: () => undefined });

		await expect(
			save(db, [entry('a', true), uncloneable], { cursor: { watermark: 9 } })
		).rejects.toThrow();

		expect(await records()).toEqual([]);
		expect(await readMeta(db, 'cursor')).toBeUndefined();
	});
});

const undone: Decision = { thread: 't', id: 'x', status: 'undone' };

describe('decisions', () => {
	it('are written with the change, and fail with it', async () => {
		const uncloneable = entry('b', true, { value: () => undefined });

		await expect(save(db, [uncloneable], { [decisionKey('x')]: undone })).rejects.toThrow();
		expect(await readDecisions(db)).toEqual([]);

		await save(db, [entry('a', true)], { [decisionKey('x')]: undone, owner: 'one' });
		expect(await readDecisions(db)).toEqual([undone]);
	});

	it('are forgotten once delivered, unless the status moved on meanwhile', async () => {
		const other: Decision = { thread: 't', id: 'y', status: 'applied' };
		await save(db, [], { [decisionKey('x')]: undone, [decisionKey('y')]: other });

		await forgetDecisions(db, [{ ...undone, status: 'applied' }, other]);

		expect(await readDecisions(db)).toEqual([undone]);
	});
});

describe('readWritten', () => {
	it('reads the records named and the meta key, skipping a record that is gone', async () => {
		await save(db, [entry('a', true), entry('b', false)], { history: 'stacks' });

		const { entries, meta } = await readWritten(db, ['a', 'gone'], 'history');

		expect(entries.map((stored) => stored.id)).toEqual(['a']);
		expect(meta).toBe('stacks');
	});
});

describe('erase', () => {
	it('takes the records with what describes them, and leaves the rest', async () => {
		await save(db, [entry('a', true)], {
			cursor: { watermark: 9 },
			history: { undo: [], redo: [] },
			invitations: [{ id: 's_a', owner: 'someone', table: 'Sets', role: 'viewer' }],
			sharedOut: ['t_a'],
			owner: 'one',
			node: 'n',
			[decisionKey('x')]: undone
		});

		await erase(db, ['owner']);

		expect(await records()).toEqual([]);
		expect(await readMeta(db, 'cursor')).toBeUndefined();
		expect(await readMeta(db, 'history')).toBeUndefined();
		expect(await readMeta(db, 'invitations')).toBeUndefined();
		expect(await readMeta(db, 'sharedOut')).toBeUndefined();
		expect(await readMeta(db, 'owner')).toBeUndefined();
		expect(await readDecisions(db)).toEqual([]);
		expect(await readMeta(db, 'node')).toBe('n');
	});

	it('takes the images and the ones waiting to leave', async () => {
		await keepImage(db, poster, new Blob(['x']), 'b_home');

		await erase(db);

		expect(await readImage(db, poster.id)).toBeUndefined();
		expect(await readOutbox(db)).toEqual([]);
	});
});

describe('handOver', () => {
	it('changes nothing while a record has not reached the server', async () => {
		await save(db, [entry('a', false), entry('b', true)], {
			cursor: { watermark: 9 },
			owner: 'one'
		});

		expect(await handOver(db, 'two')).toBe(false);

		expect(await records()).toEqual(['a', 'b']);
		expect(await readMeta(db, 'cursor')).toEqual({ watermark: 9 });
		expect(await readMeta(db, 'owner')).toBe('one');
	});

	it('changes nothing while a decision has not reached the server', async () => {
		await save(db, [entry('a', false)], { owner: 'one', [decisionKey('x')]: undone });

		expect(await handOver(db, 'two')).toBe(false);

		expect(await records()).toEqual(['a']);
		expect(await readMeta(db, 'owner')).toBe('one');
	});

	it('changes nothing while an image has not reached the server', async () => {
		await save(db, [entry('a', false)], { owner: 'one' });
		await keepImage(db, poster, new Blob(['x']), 'b_home');

		expect(await handOver(db, 'two')).toBe(false);
		await sent(db, 'b_home', poster.id);
		expect(await handOver(db, 'two')).toBe(true);
	});

	it('does not wait for a discarded image no row holds', async () => {
		await save(db, [entry('a', false)], { owner: 'one' });
		await keepImage(db, poster, new Blob(['x']), 'b_home');
		await markOutbox(db, { base: 'b_home', ref: poster }, { aside: true });

		expect(await handOver(db, 'two')).toBe(true);
	});

	it('empties the store for the new owner once everything has', async () => {
		await save(db, [entry('a', false)], { cursor: { watermark: 9 }, syncedAt: 1, owner: 'one' });

		expect(await handOver(db, 'two')).toBe(true);

		expect(await records()).toEqual([]);
		expect(await readMeta(db, 'cursor')).toBeUndefined();
		// Left, the new owner's first sync would not ask whether the account is new.
		expect(await readMeta(db, 'syncedAt')).toBeUndefined();
		expect(await readMeta(db, 'owner')).toBe('two');
	});
});

describe('openLocal', () => {
	it('upgrades a store of the first version and keeps its unsent records', async () => {
		const name = `old-${opened}`;
		const old = await openDB(name, 1, {
			upgrade(store) {
				store.createObjectStore('records', { keyPath: 'id' });
				store.createObjectStore('meta');
			}
		});
		await old.put('records', entry('a', true));
		await old.put('meta', 4, 'watermark');
		old.close();

		const upgraded = await openLocal(name);
		await keepImage(upgraded, poster, new Blob(['x']), 'b_home');

		expect(await upgraded.get('records', 'a')).toEqual(entry('a', true));
		expect(await readMeta(upgraded, 'watermark')).toBe(4);
		expect((await readOutbox(upgraded)).map((item) => item.ref.id)).toEqual([poster.id]);
		upgraded.close();
	});
});

describe('an ordered erase', () => {
	beforeEach(() => {
		const stored = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => stored.set(key, value),
			removeItem: (key: string) => stored.delete(key),
			key: (at: number) => [...stored.keys()][at] ?? null,
			get length() {
				return stored.size;
			}
		});
		return () => vi.unstubAllGlobals();
	});

	it('runs at the next start when the page died first, and only once', async () => {
		await save(db, [entry('row', true)], { owner: 'me', cursor: 4 });
		orderErase(['owner']);
		db.close();

		db = await openLocal(`test-${opened}`);
		await eraseIfOrdered(db);
		expect(await records()).toEqual([]);
		expect(await readMeta(db, 'owner')).toBeUndefined();
		expect(await readMeta(db, 'cursor')).toBeUndefined();

		await save(db, [entry('new', true)]);
		await eraseIfOrdered(db);
		expect(await records()).toEqual(['new']);
	});
});

describe('a table shared with the account', () => {
	it('is remembered with its cursor, and leaves with its records in one write', async () => {
		await save(db, [entry('a', false), entry('b', false)], {
			[shareKey('t_1')]: { watermark: 3, mark: 'm' },
			[shareKey('t_2')]: { watermark: 0 },
			cursor: { watermark: 9 }
		});
		expect(await readShares(db)).toEqual({
			t_1: { watermark: 3, mark: 'm' },
			t_2: { watermark: 0 }
		});

		await save(db, [], { [shareKey('t_1')]: undefined }, ['a']);

		expect(await records()).toEqual(['b']);
		expect(await readShares(db)).toEqual({ t_2: { watermark: 0 } });
		expect(await readMeta(db, 'cursor')).toEqual({ watermark: 9 });
	});

	it('takes its images with it, counting those never sent, and leaves the others', async () => {
		const other: ImageRef = { ...poster, id: 'b'.repeat(64) };
		await keepImage(db, poster, new Blob(['x']), 's_1_0123456789ab');
		await keepImage(db, other, new Blob(['y']), 'b_1');

		expect(await dropImages(db, 's_1_0123456789ab', [poster.id])).toBe(1);

		expect(await readImage(db, poster.id)).toBeUndefined();
		expect(await readImage(db, other.id)).toBeDefined();
		expect((await readOutbox(db)).map(({ base }) => base)).toEqual(['b_1']);
	});
});

it('rewrites a stored switch-off once, leaving what was unsent unsent', async () => {
	const off = (id: string, dirty: boolean): Stored => ({
		id,
		dirty,
		rec: {
			id,
			kind: 'field',
			data: { lookup: null },
			clocks: { lookup: '0mvxwzguo.0001.xq61ig' }
		} as unknown as Rec
	});
	const lookups = async () =>
		(await db.getAll('records')).map(({ id, dirty, rec }) => [id, dirty, rec.data.lookup]);
	const theirs = off('shared', false);
	theirs.rec.base = 's_1_0123456789ab';
	await save(db, [off('clean', false), off('unsent', true), theirs]);

	await rewriteStoredOff(db);
	expect(await lookups()).toEqual([
		// Sent, as the server converted only what it held then; never for another's table.
		['clean', true, { provider: 'none' }],
		['shared', false, { provider: 'none' }],
		['unsent', true, { provider: 'none' }]
	]);

	// Since then, `null` is what an undo of turning suggestions on leaves.
	await save(db, [off('undone', true)]);
	await rewriteStoredOff(db);
	expect((await lookups()).at(-2)).toEqual(['undone', true, null]);
});
