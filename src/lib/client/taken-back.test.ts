import 'fake-indexeddb/auto';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteRecords, insertRows, updateRecord } from '../core/actions.ts';
import type { Rec } from '../core/model.ts';
import { DELETED, isDeleted } from '../core/model.ts';
import type { SyncResponse } from '../core/protocol.ts';
import type { Role } from '../core/shared.ts';
import { sharedBase } from '../core/shared.ts';
import { app } from './app.svelte.ts';
import { keepImage } from './local.ts';

vi.hoisted(() => {
	const same = <T>(value: T): T => value;
	const localStorage = { length: 0, key: () => null, getItem: () => null };
	Object.assign(globalThis, { $state: Object.assign(same, { raw: same }), localStorage });
});

const BASE = 's_sets_0123456789ab';
const AT = '001797948983802-0000-owner';
const rec = (id: string, kind: Rec['kind'], parent: string, data: Rec['data'], at = AT): Rec => ({
	id,
	kind,
	base: BASE,
	parent,
	data,
	clocks: Object.fromEntries(Object.keys(data).map((key) => [key, at]))
});

const table = [
	rec('t_sets', 'table', BASE, { name: 'Sets' }),
	rec('f_name', 'field', 't_sets', { name: 'Exercise', type: 'text', order: 0 }),
	rec('r_squat', 'row', 't_sets', { _at: 1, f_name: 'Squat' }),
	rec('r_bench', 'row', 't_sets', { _at: 2, f_name: 'Bench' })
];

let watermark = 0;
function answer(
	role: Role,
	records: Rec[],
	refused: SyncResponse['refused'] = [],
	whole = false
): SyncResponse {
	watermark += 1;
	return {
		watermark,
		records: [],
		refused,
		rejected: [],
		whole: null,
		shared: [
			{
				table: 't_sets',
				base: sharedBase(BASE, 'owner@example.com', role),
				changes: { watermark, records, whole }
			}
		]
	} as SyncResponse;
}

const refusal = (sent: Rec) => ({ id: sent.id, keys: ['f_name'] });
const later = (stored: Rec, data: Rec['data'] = stored.data): Rec => ({
	...stored,
	data: { ...stored.data, ...data },
	clocks: Object.fromEntries(
		Object.keys({ ...stored.data, ...data }).map((key) => [key, `9${AT.slice(1)}`])
	)
});

beforeAll(() => app.load());

beforeEach(async () => {
	await app.settle([], { ...answer('editor', []), shared: [] }, [BASE]);
	await app.settle([], answer('editor', table, [], true));
});

const rename = (row: string, name: string) =>
	app.apply(updateRecord(app.ws, row, { f_name: name }), 'Edit');

describe('an editor who may now only read', () => {
	it('hears how many of their changes were lost', async () => {
		rename('r_squat', 'Front squat');
		const { changes } = insertRows(app.ws, 't_sets', [{ f_name: 'Row' }]);
		app.apply(changes, 'Add');
		const push = app.dirtyRecords();
		expect(push).toHaveLength(2);
		const added = push.find(({ id }) => id !== 'r_squat') as Rec;
		const taken = await app.settle(
			push,
			answer(
				'viewer',
				[later(table[2]), { ...added, data: { [DELETED]: true }, clocks: { [DELETED]: `9${AT}` } }],
				push.map(refusal)
			),
			[BASE]
		);
		expect(taken).toEqual({
			gone: [],
			readOnly: [{ base: BASE, name: 'Sets', unsent: 2 }],
			deleted: [],
			unadded: [],
			refused: false
		});
		expect(app.ws.rowTitle('r_squat')).toBe('Squat');
	});

	it('hears of it with nothing lost, once', async () => {
		const read = () => app.settle([], answer('viewer', []), [BASE]);
		expect((await read()).readOnly).toEqual([{ base: BASE, name: 'Sets', unsent: 0 }]);
		expect((await read()).readOnly).toEqual([]);
	});

	it('hears of a photo that never left, which stops waiting', async () => {
		const db = await app.store();
		if (db === undefined) throw new Error('no store');
		const ref = { id: 'a'.repeat(64), type: 'image/png' as const, w: 1, h: 1, size: 1 };
		await keepImage(db, ref, new Blob(['x']), BASE);
		const taken = await app.settle([], answer('viewer', []), [BASE]);
		expect(taken.readOnly).toEqual([{ base: BASE, name: 'Sets', unsent: 1 }]);
		expect(await db.count('outbox')).toBe(0);
	});
});

describe('a row its owner deleted under an edit', () => {
	it('is named, by the title the guest last saw', async () => {
		rename('r_bench', 'Bench press');
		const push = app.dirtyRecords();
		const taken = await app.settle(
			push,
			answer('editor', [later(table[3], { [DELETED]: true })], push.map(refusal)),
			[BASE]
		);
		expect(taken).toEqual({
			gone: [],
			readOnly: [],
			deleted: ['Bench press'],
			unadded: [],
			refused: false
		});
		expect(isDeleted(app.ws.get('r_bench') as Rec)).toBe(true);
	});

	it('says nothing when the guest deleted it too', async () => {
		app.apply(deleteRecords(app.ws, ['r_bench']), 'Delete');
		const taken = await app.settle(
			app.dirtyRecords(),
			answer('editor', [later(table[3], { [DELETED]: true })]),
			[BASE]
		);
		expect(taken).toEqual({ gone: [], readOnly: [], deleted: [], unadded: [], refused: false });
	});
});

it('a new row the table never took is not said to be deleted', async () => {
	app.apply(insertRows(app.ws, 't_sets', [{ f_name: 'Row' }]).changes, 'Add');
	const [added] = app.dirtyRecords();
	const back = { ...added, data: { [DELETED]: true }, clocks: { [DELETED]: `9${AT}` } };
	const taken = await app.settle(
		[added],
		answer('editor', [back], [{ id: added.id, keys: ['_at', 'f_name'] }]),
		[BASE]
	);
	expect(taken).toEqual({
		gone: [],
		readOnly: [],
		deleted: [],
		unadded: ['Row'],
		refused: false
	});
});

it('any other refusal stays one', async () => {
	rename('r_squat', 'Front squat');
	const push = app.dirtyRecords();
	const taken = await app.settle(push, answer('editor', [later(table[2])], push.map(refusal)), [
		BASE
	]);
	expect(taken).toEqual({ gone: [], readOnly: [], deleted: [], unadded: [], refused: true });
});

it('a table no longer shared counts its own losses alone', async () => {
	rename('r_squat', 'Front squat');
	const push = app.dirtyRecords();
	const taken = await app.settle(
		push,
		{ ...answer('editor', []), shared: [], refused: push.map(refusal) },
		[BASE]
	);
	expect(taken).toEqual({
		gone: [{ base: BASE, name: 'Sets', unsent: 1 }],
		readOnly: [],
		deleted: [],
		unadded: [],
		refused: false
	});
});
