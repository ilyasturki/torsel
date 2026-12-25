import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import names from '#lib/i18n/names.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../core/actions.ts';
import type { Actor } from '../../core/access.ts';
import { PATH, SOURCE } from '../../core/access.ts';
import { formatClock, Hlc, parseClock } from '../../core/clock.ts';
import { sameRec } from '../../core/merge.ts';
import type { Rec } from '../../core/model.ts';
import { isDeleted } from '../../core/model.ts';
import type { Cursor, SyncResponse } from '../../core/protocol.ts';
import { lacking } from '../../core/replica.ts';
import { Workspace } from '../../core/workspace.ts';
import { createUser } from '../auth/accounts.ts';
import { createDatabase } from './client.ts';
import { runMigrations } from './migrate.ts';
import { loadReached, loadWorkspace, syncExchange, writeChanges } from './records.ts';
import { records } from './schema.ts';

async function setup(): Promise<{ db: ReturnType<typeof createDatabase>; userId: string }> {
	const db = createDatabase(':memory:');
	runMigrations(db);
	const user = await createUser(db, 'me@example.com', 'correct horse');
	return { db, userId: user.id };
}

function device(node: string): { ws: Workspace; hlc: Hlc; pending: Map<string, Rec> } {
	return { ws: new Workspace(), hlc: new Hlc(node), pending: new Map() };
}

function act(dev: ReturnType<typeof device>, changes: ReturnType<typeof updateRecord>): void {
	for (const change of changes) {
		const { rec } = dev.ws.stamp(change, dev.hlc.tick());
		dev.pending.set(rec.id, rec);
	}
}

describe('sync', () => {
	it('keeps both edits when two devices change different cells of one row', async () => {
		const { db, userId } = await setup();
		const phone = device('phone');
		const laptop = device('laptop');

		const base = createBase(phone.ws, 'Muscu');
		act(phone, base.changes);
		const table = createTable(
			phone.ws,
			base.id,
			'Séries',
			[
				{ name: 'Poids', type: 'number' },
				{ name: 'Reps', type: 'number' }
			],
			() => defaultViews(names.en)
		);
		act(phone, table.changes);
		const [poids, reps] = table.fieldIds;
		const rows = insertRows(phone.ws, table.id, [{ [poids]: 80, [reps]: 6 }]);
		act(phone, rows.changes);

		const first = syncExchange(
			db,
			{ user: userId, path: 'device' },
			{ watermark: 0, push: [...phone.pending.values()] }
		);
		phone.pending.clear();
		expect(first.records).toHaveLength(0);

		const pulled = syncExchange(db, { user: userId, path: 'device' }, { watermark: 0, push: [] });
		for (const rec of pulled.records) {
			laptop.ws.put(rec);
		}
		expect(laptop.ws.rows(table.id)).toHaveLength(1);

		act(phone, updateRecord(phone.ws, rows.ids[0], { [poids]: 82.5 }));
		act(laptop, updateRecord(laptop.ws, rows.ids[0], { [reps]: 7 }));

		syncExchange(
			db,
			{ user: userId, path: 'device' },
			{ watermark: first.watermark, push: [...phone.pending.values()] }
		);
		const back = syncExchange(
			db,
			{ user: userId, path: 'device' },
			{
				watermark: pulled.watermark,
				push: [...laptop.pending.values()]
			}
		);

		const merged = back.records.find((rec) => rec.id === rows.ids[0]);
		expect(merged?.data[poids]).toBe(82.5);
		expect(merged?.data[reps]).toBe(7);
	});

	it('keeps the choice each of two devices added, and the setting each changed', async () => {
		const { db, userId } = await setup();
		const actor = { user: userId, path: 'device' } as const;
		const phone = device('phone');
		const laptop = device('laptop');
		const base = createBase(phone.ws, 'Films');
		act(phone, base.changes);
		const table = createTable(
			phone.ws,
			base.id,
			'Films',
			[{ name: 'Genre', type: 'choice', choices: [{ name: 'Drama', color: null }] }],
			() => defaultViews(names.en)
		);
		act(phone, table.changes);
		const [genre] = table.fieldIds;
		const view = phone.ws.views(table.id)[0].id;
		const send = (dev: ReturnType<typeof device>, watermark: number): number => {
			const answer = syncExchange(db, actor, { watermark, push: [...dev.pending.values()] });
			dev.pending.clear();
			for (const rec of answer.records) dev.ws.put(rec);
			return answer.watermark;
		};
		const start = send(phone, 0);
		send(laptop, 0);

		const add = (dev: ReturnType<typeof device>, name: string): void => {
			const choices = [...(dev.ws.field(genre)?.choices ?? []), { name, color: null }];
			act(dev, updateRecord(dev.ws, genre, { choices }));
		};
		const set = (dev: ReturnType<typeof device>, setting: Record<string, string>): void => {
			const config = { ...dev.ws.view(view)?.config, ...setting };
			act(dev, updateRecord(dev.ws, view, { config }));
		};
		add(phone, 'Horror');
		set(phone, { rowHeight: 'tall' });
		add(laptop, 'Comedy');
		set(laptop, { group: genre });
		send(phone, start);
		send(laptop, start);
		send(phone, start);

		for (const ws of [phone.ws, laptop.ws, loadWorkspace(db, userId)]) {
			expect(
				ws
					.field(genre)
					?.choices?.map((choice) => choice.name)
					.toSorted()
			).toEqual(['Comedy', 'Drama', 'Horror']);
			expect(ws.view(view)?.config).toMatchObject({ rowHeight: 'tall', group: genre });
		}
	});

	it('stamps server writes after the edits they touch', async () => {
		const { db, userId } = await setup();
		const phone = device('phone');
		const base = createBase(phone.ws, 'B');
		act(phone, base.changes);
		syncExchange(
			db,
			{ user: userId, path: 'device' },
			{ watermark: 0, push: [...phone.pending.values()] }
		);

		const ws = loadWorkspace(db, userId, base.id);
		writeChanges(
			db,
			{ user: userId, path: 'mcp' },
			ws,
			updateRecord(ws, base.id, { name: 'Renommée' })
		);

		expect(loadWorkspace(db, userId).base(base.id)?.name).toBe('Renommée');
	});

	it('orders two server writes made in the same millisecond from the same snapshot', async () => {
		const { db, userId } = await setup();
		const phone = device('phone');
		const base = createBase(phone.ws, 'B');
		act(phone, base.changes);
		syncExchange(
			db,
			{ user: userId, path: 'device' },
			{ watermark: 0, push: [...phone.pending.values()] }
		);

		const first = loadWorkspace(db, userId);
		const second = loadWorkspace(db, userId);
		const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
		try {
			writeChanges(
				db,
				{ user: userId, path: 'mcp' },
				first,
				updateRecord(first, base.id, { name: 'First' })
			);
			writeChanges(
				db,
				{ user: userId, path: 'mcp' },
				second,
				updateRecord(second, base.id, { name: 'Second' })
			);
		} finally {
			now.mockRestore();
		}

		expect(loadWorkspace(db, userId).base(base.id)?.name).toBe('Second');
	});
});

describe('loading what a query reaches', () => {
	it('reads the account’s shape without going through its rows', async () => {
		const { db, userId } = await setup();
		const prepare = vi.spyOn(db.$client, 'prepare');
		loadReached(db, userId, () => []);
		const [shape] = prepare.mock.calls[0];
		prepare.mockRestore();

		const plan = db.$client.prepare(`explain query plan ${shape}`).all();
		expect(JSON.stringify(plan)).toContain('records_user_shape_idx');
	});
});

describe('a device that sends no mark, as an older app does', () => {
	it('gets only what it has not seen, and everything once its watermark is unknown', async () => {
		const { db, userId } = await setup();
		const actor: Actor = { user: userId, path: 'device' };
		const phone = device('phone');
		act(phone, createBase(phone.ws, 'Muscu').changes);
		const first = syncExchange(db, actor, { watermark: 0, push: [...phone.pending.values()] });

		const next = syncExchange(db, actor, { watermark: first.watermark, push: [] });
		expect(next.records).toEqual([]);
		expect(next.whole).toBeNull();
		const ahead = syncExchange(db, actor, { watermark: first.watermark + 5, push: [] });
		expect(ahead.records).toHaveLength(1);
		expect(ahead.whole).not.toBeNull();
	});
});

describe('a database put back to an earlier state', () => {
	const dirs: string[] = [];
	afterEach(() => {
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	async function backed() {
		const dir = mkdtempSync(join(tmpdir(), 'torsel-restore-'));
		dirs.push(dir);
		// Synced, every commit waits on the disk, past the test's time limit when the machine is loaded.
		const open = (file: string): ReturnType<typeof createDatabase> => {
			const opened = createDatabase(file);
			opened.$client.exec('pragma synchronous = off');
			return opened;
		};
		let db = open(join(dir, 'live.db'));
		runMigrations(db);
		const { id: userId } = await createUser(db, 'me@example.com', 'correct horse');
		const person: Actor = { user: userId, path: 'device' };

		const joins = (node: string) => {
			const dev = { ...device(node), cursor: { watermark: 0 } as Cursor };
			const sync = (): SyncResponse => {
				const push = [...dev.pending.values()];
				const answer = syncExchange(db, person, { ...dev.cursor, push });
				dev.pending.clear();
				for (const rec of answer.records) dev.ws.put(rec);
				if (answer.whole !== null) {
					for (const id of lacking(dev.ws, push, answer.records)) {
						dev.pending.set(id, dev.ws.get(id) as Rec);
					}
				}
				dev.cursor = { watermark: answer.watermark, mark: answer.mark };
				return answer;
			};
			return { ...dev, sync };
		};

		const phone = joins('phone');
		const laptop = joins('laptop');
		const base = createBase(phone.ws, 'Gym');
		act(phone, base.changes);
		const table = createTable(
			phone.ws,
			base.id,
			'Lifts',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Notes', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		act(phone, table.changes);
		phone.sync();
		laptop.sync();

		let copies = 0;
		return {
			phone,
			laptop,
			table: table.id,
			fields: table.fieldIds,
			log: (dev: typeof phone, name: string): string => {
				const made = insertRows(dev.ws, table.id, [{ [table.fieldIds[0]]: name }]);
				act(dev, made.changes);
				return made.ids[0];
			},
			backup: (): string => {
				const file = join(dir, `backup-${(copies += 1)}.db`);
				db.$client.exec(`vacuum into '${file}'`);
				return file;
			},
			restore: (file: string): void => {
				db.$client.close();
				db = open(file);
			},
			write: (path: Actor['path'], build: (ws: Workspace) => ReturnType<typeof updateRecord>) => {
				const ws = loadWorkspace(db, userId);
				writeChanges(db, { user: userId, path }, ws, build(ws));
			},
			names: (ws: Workspace = loadWorkspace(db, userId)): unknown[] =>
				ws.rows(table.id).map((row) => row.data[table.fieldIds[0]])
		};
	}

	it('gets the lost rows back from the device, and sends it what was written since', async () => {
		const s = await backed();
		const backup = s.backup();
		for (let set = 1; set <= 5; set += 1) s.log(s.phone, `Set ${set}`);
		s.phone.sync();
		s.laptop.sync();

		s.restore(backup);
		expect(s.names()).toEqual([]);
		s.write(
			'mcp',
			(ws) => insertRows(ws, s.table, [{ [s.fields[0]]: 'After the restore' }]).changes
		);

		s.phone.sync();
		expect(s.phone.pending.size).toBe(5);
		s.phone.sync();
		s.laptop.sync();

		const all = ['Set 1', 'Set 2', 'Set 3', 'Set 4', 'Set 5', 'After the restore'];
		expect(s.names().toSorted()).toEqual(all.toSorted());
		expect(s.names(s.phone.ws)).toEqual(s.names());
		expect(s.names(s.laptop.ws)).toEqual(s.names());
		expect(s.phone.sync().whole).toBeNull();
	});

	it('is noticed even once new writes have overtaken the device', async () => {
		const s = await backed();
		const backup = s.backup();
		s.log(s.phone, 'Lost');
		s.phone.sync();

		s.restore(backup);
		for (let row = 1; row <= 5; row += 1) {
			s.write('mcp', (ws) => insertRows(ws, s.table, [{ [s.fields[0]]: `New ${row}` }]).changes);
		}
		s.laptop.sync();
		s.phone.sync();
		s.phone.sync();

		expect(s.names()).toContain('Lost');
		expect(s.names(s.phone.ws)).toHaveLength(6);
	});

	it('gets a linked table’s rows back with the person’s own notes on them', async () => {
		const s = await backed();
		const [title, notes] = s.fields;
		s.write('connector', (ws) => [
			...updateRecord(ws, s.table, { [SOURCE]: { kind: 'rss' } }),
			...updateRecord(ws, title, { [PATH]: 'title' })
		]);
		const backup = s.backup();
		s.write('connector', (ws) => insertRows(ws, s.table, [{ [title]: 'Alien' }]).changes);
		s.phone.sync();
		const [row] = s.phone.ws.rows(s.table);
		act(s.phone, updateRecord(s.phone.ws, row.id, { [notes]: 'seen twice' }));
		s.phone.sync();

		s.restore(backup);
		s.phone.sync();
		expect(s.phone.sync().refused).toEqual([]);
		s.laptop.sync();

		expect(s.laptop.ws.live(row.id)?.data).toMatchObject({
			[title]: 'Alien',
			[notes]: 'seen twice'
		});
	});
});

it('takes the rest of a push when one of its records is malformed', async () => {
	const { db, userId } = await setup();
	const good: Rec = {
		id: 'b_good',
		kind: 'base',
		base: 'b_good',
		parent: '',
		data: { name: 'Gym' },
		clocks: { name: new Hlc('phone').tick() }
	};
	const answer = syncExchange(
		db,
		{ user: userId, path: 'device' },
		{ watermark: 0, push: [{ ...good, id: 'b_bad', clocks: {} }, good] }
	);
	expect(answer.rejected).toEqual([0]);
	expect([...loadWorkspace(db, userId).records.keys()]).toEqual(['b_good']);
});

describe('a clock from the future', () => {
	const YEAR = 365 * 24 * 3_600_000;

	async function synced() {
		const { db, userId } = await setup();
		const person: Actor = { user: userId, path: 'device' };
		const rec = (wall: number, name: string): Rec => ({
			id: 'r_far',
			kind: 'row',
			base: 'b_1',
			parent: 't_1',
			data: { f_a: name },
			clocks: { f_a: formatClock(wall, 0, 'phone') }
		});
		const push = (sent: Rec): Rec | undefined => {
			syncExchange(db, person, { watermark: 0, push: [sent] });
			return loadWorkspace(db, userId).get('r_far');
		};
		return { db, userId, rec, push };
	}

	it('becomes the server’s time, so a later edit from another device wins', async () => {
		const s = await synced();
		const kept = s.push(s.rec(Date.now() + YEAR, 'fast'));
		expect(kept?.data.f_a).toBe('fast');
		expect(parseClock(kept?.clocks.f_a ?? '').wall).toBeLessThanOrEqual(Date.now());
		expect(s.push(s.rec(Date.now() + 1000, 'after'))?.data.f_a).toBe('after');
	});

	it('stays on a record that already has it, which a write still replaces', async () => {
		const s = await synced();
		const old = s.rec(Date.now() + YEAR, 'old');
		s.db
			.insert(records)
			.values({ userId: s.userId, id: old.id, baseId: old.base, seq: 1, record: old })
			.run();
		const ws = loadWorkspace(s.db, s.userId);
		expect(ws.get(old.id)?.clocks).toEqual(old.clocks);

		const edit = {
			...old,
			data: { f_a: 'new' },
			clocks: { f_a: new Hlc('pc').tick(old.clocks.f_a) }
		};
		expect(s.push(edit)?.clocks).toEqual(edit.clocks);
	});
});

describe('access on the server merge', () => {
	async function sourced() {
		const { db, userId } = await setup();
		const phone = device('phone');
		const base = createBase(phone.ws, 'Films');
		act(phone, base.changes);
		const table = createTable(
			phone.ws,
			base.id,
			'Movies',
			[
				{ name: 'Title', type: 'text' },
				{ name: 'Notes', type: 'text' }
			],
			() => defaultViews(names.en)
		);
		act(phone, table.changes);
		const [title, notes] = table.fieldIds;
		const person: Actor = { user: userId, path: 'device' };
		const rows = insertRows(phone.ws, table.id, [{ [title]: 'Alien' }]);
		act(phone, rows.changes);
		const exchange = ({ watermark, mark }: Cursor) => {
			const response = syncExchange(db, person, {
				watermark,
				mark,
				push: [...phone.pending.values()]
			});
			phone.pending.clear();
			for (const rec of response.records) phone.ws.put(rec);
			return response;
		};
		const first = exchange({ watermark: 0 });
		const lock = (): void => {
			const ws = loadWorkspace(db, userId);
			writeChanges(db, { user: userId, path: 'connector' }, ws, [
				...updateRecord(ws, table.id, { [SOURCE]: { kind: 'rss' } }),
				...updateRecord(ws, title, { [PATH]: 'title' })
			]);
		};
		return {
			db,
			userId,
			phone,
			exchange,
			lock,
			cursor: first,
			table: table.id,
			title,
			notes,
			row: rows.ids[0]
		};
	}

	it('stamps the stored value back over an offline edit of a source field, and the device converges', async () => {
		const s = await sourced();
		act(s.phone, updateRecord(s.phone.ws, s.row, { [s.title]: 'Aliens', [s.notes]: 'seen twice' }));
		s.lock();

		const answer = s.exchange(s.cursor);

		expect(answer.refused).toEqual([{ id: s.row, keys: [s.title] }]);
		const stored = loadWorkspace(s.db, s.userId).get(s.row);
		expect(stored?.data[s.title]).toBe('Alien');
		expect(stored?.data[s.notes]).toBe('seen twice');
		expect(sameRec(s.phone.ws.get(s.row), stored)).toBe(true);

		s.phone.pending.set(s.row, s.phone.ws.get(s.row) as Rec);
		const again = s.exchange(answer);
		expect(again.records).toEqual([]);
		expect(again.refused).toEqual([]);
	});

	it('writes nothing for a replay its own stamp already outran', async () => {
		const s = await sourced();
		act(s.phone, updateRecord(s.phone.ws, s.row, { [s.title]: 'Aliens' }));
		const refused = s.phone.ws.get(s.row) as Rec;
		s.lock();
		const answer = s.exchange(s.cursor);

		s.phone.pending.set(s.row, refused);
		const replay = s.exchange(answer);
		expect(replay.refused).toEqual([]);
		expect(replay.records.map((rec) => rec.id)).toEqual([s.row]);
	});

	it('tombstones a row the device added to a source table', async () => {
		const s = await sourced();
		s.lock();
		s.exchange(s.cursor);
		const added = insertRows(s.phone.ws, s.table, [{ [s.notes]: 'mine' }]);
		act(s.phone, added.changes);

		const answer = s.exchange(s.cursor);

		expect(answer.refused.map((refusal) => refusal.id)).toEqual(added.ids);
		expect(isDeleted(s.phone.ws.get(added.ids[0]) as Rec)).toBe(true);
		expect(
			loadWorkspace(s.db, s.userId)
				.rows(s.table)
				.map((row) => row.id)
		).toEqual([s.row]);
	});

	it('tombstones a row added to a source table even when it carries no key', async () => {
		const s = await sourced();
		s.lock();
		const answer = s.exchange(s.cursor);
		const base = s.phone.ws.get(s.table)?.base as string;
		const ghost: Rec = { id: 'r_ghost', kind: 'row', base, parent: s.table, data: {}, clocks: {} };
		s.phone.ws.put(ghost);
		s.phone.pending.set(ghost.id, ghost);

		const refused = s.exchange(answer);

		expect(refused.refused.map((refusal) => refusal.id)).toEqual([ghost.id]);
		expect(isDeleted(s.phone.ws.get(ghost.id) as Rec)).toBe(true);
		expect(
			loadWorkspace(s.db, s.userId)
				.rows(s.table)
				.map((row) => row.id)
		).toEqual([s.row]);
	});

	it('keeps a server write off a source field and lets a connector write it', async () => {
		const s = await sourced();
		s.lock();
		const ws = loadWorkspace(s.db, s.userId);
		writeChanges(
			s.db,
			{ user: s.userId, path: 'mcp' },
			ws,
			updateRecord(ws, s.row, { [s.title]: 'Prometheus', [s.notes]: 'meh' })
		);
		let stored = loadWorkspace(s.db, s.userId).get(s.row);
		expect(stored?.data[s.title]).toBe('Alien');
		expect(stored?.data[s.notes]).toBe('meh');

		const fresh = loadWorkspace(s.db, s.userId);
		writeChanges(
			s.db,
			{ user: s.userId, path: 'connector' },
			fresh,
			updateRecord(fresh, s.row, { [s.title]: 'Alien³' })
		);
		stored = loadWorkspace(s.db, s.userId).get(s.row);
		expect(stored?.data[s.title]).toBe('Alien³');
	});

	it('keeps a device from giving its own field a path', async () => {
		const s = await sourced();
		act(s.phone, updateRecord(s.phone.ws, s.notes, { [PATH]: 'notes' }));
		const answer = s.exchange(s.cursor);
		expect(answer.refused).toEqual([{ id: s.notes, keys: [PATH] }]);
		expect(s.phone.ws.get(s.notes)?.data[PATH]).toBeNull();
	});
});
