import type { Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { RequestEvent } from '@sveltejs/kit';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createBase, addField, createTable, defaultViews, updateRow } from '../../core/actions.ts';
import names from '../../i18n/names.ts';
import { createUser } from '../auth/accounts.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { loadWorkspace, writeChanges } from '../db/records.ts';
import { serially } from '../db/serial.ts';
import { sourceHost } from '../sources/host.ts';
import { overLimit } from '../sources/limits.ts';
import { readSource, updateSource } from '../sources/store.ts';
import type { McpCaller } from './mcp.ts';
import type { SourceHost } from './source-tools.ts';
import { callApproved, within } from './mcp.fixture.test.ts';
import { listThreads, readActions } from './threads.ts';

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock('../db/client.ts', async (original) => ({
	...(await original<typeof import('../db/client.ts')>()),
	getDatabase: () => shared.db
}));

const { PATCH } = await import('../../../routes/api/sources/[table]/+server.ts');

const MOVIES = 'id,Title\n1,Alien\n2,Heat\n';

let server: Server;
let link: string;
let slow: { hold: boolean; release: () => void } = { hold: false, release: () => undefined };
let db: Database;
let userId: string;
let caller: McpCaller;

beforeAll(async () => {
	process.env.TORSEL_FETCH_PRIVATE = '1';
	process.env.TORSEL_SECRETS_KEY = 'a'.repeat(64);
	server = createServer((_request, response) => {
		const answer = () => {
			if (response.headersSent) return;
			response.writeHead(200, { 'content-type': 'text/csv' });
			response.end(MOVIES);
		};
		if (!slow.hold) {
			answer();
			return;
		}
		const timer = setTimeout(answer, 5000);
		const previous = slow.release;
		slow.release = () => {
			previous();
			clearTimeout(timer);
			answer();
		};
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	link = `http://127.0.0.1:${(server.address() as AddressInfo).port}/movies.csv`;
});

afterAll(() => {
	server.close();
	delete process.env.TORSEL_FETCH_PRIVATE;
});

beforeEach(async () => {
	db = createDatabase(':memory:');
	runMigrations(db);
	shared.db = db;
	userId = (await createUser(db, 'me@example.com', 'correct horse')).id;
	const ws = loadWorkspace(db, userId);
	const base = createBase(ws, 'Notes');
	writeChanges(db, { user: userId, path: 'mcp' }, ws, base.changes);
	const table = createTable(ws, base.id, 'Notes', [{ name: 'Title', type: 'text' }], () =>
		defaultViews(names.en)
	);
	writeChanges(db, { user: userId, path: 'mcp' }, ws, table.changes);
	caller = { userId, tokenId: 'test', label: 'Test', access: 'write' };
	slow = { hold: false, release: () => undefined };
});

function tool(name: string, args: unknown): Promise<{ isError?: boolean; text: string }> {
	return callApproved(db, caller, name, args);
}

function movies(): Parameters<SourceHost['connect']>[0] {
	return {
		base: null,
		name: 'Movies',
		label: 'movies',
		url: link,
		auth: { kind: 'none', name: null },
		rows: null,
		key: 'id',
		filter: null,
		every: 'hour',
		missing: 'remove',
		columns: [
			{ path: 'id', name: 'id', type: 'text' },
			{ path: 'Title', name: 'Title', type: 'text' }
		]
	};
}

// Outside any turn, so the tool under test is the only nesting.
async function linked(name = 'Movies'): Promise<void> {
	expect((await within(sourceHost(db, userId).connect({ ...movies(), name }))).run.ok).toBe(true);
}

async function connected(): Promise<void> {
	const answer = await within(tool('connect_source', { url: link, name: 'Movies', key: 'id' }));
	expect(answer.isError, answer.text).toBeFalsy();
}

async function laterWriteLands(): Promise<void> {
	const answer = await within(
		tool('add_rows', { base: 'Notes', table: 'Notes', rows: [{ Title: 'after' }] })
	);
	expect(answer.isError, answer.text).toBeFalsy();
}

describe('mcp source tools inside the account turn', () => {
	it('connect_source resolves, and a later write too', async () => {
		await connected();
		await laterWriteLands();
	});

	it('undo takes back the table connect_source made, whatever the sync wrote on it', async () => {
		await connected();
		const answer = await within(tool('undo', {}));
		expect(answer.isError, answer.text).toBeFalsy();
		const ws = loadWorkspace(db, userId);
		const left = ws.bases().flatMap((base) => ws.tables(base.id));
		expect(left.map((table) => table.name)).toEqual(['Notes']);
	});

	it('undo keeps a linked table holding a column the person added and filled', async () => {
		await connected();
		const ws = loadWorkspace(db, userId);
		const table = ws
			.bases()
			.flatMap((base) => ws.tables(base.id))
			.find((item) => item.name === 'Movies')!;
		const added = addField(ws, table.id, { name: 'Seen', type: 'text' });
		writeChanges(db, { user: userId, path: 'device' }, ws, added.changes);
		const filled = updateRow(ws, ws.rows(table.id)[0].id, { [added.id]: 'yes' });
		writeChanges(db, { user: userId, path: 'device' }, ws, filled);

		const answer = await within(tool('undo', {}));
		expect(answer.text).toContain('kept');
		expect(loadWorkspace(db, userId).table(table.id)).toBeDefined();
	});

	it('refresh_source resolves, and a later write too', async () => {
		await linked();
		const answer = await within(tool('refresh_source', { table: 'Movies' }));
		expect(answer.isError, answer.text).toBeFalsy();
		await laterWriteLands();
	});
});

describe('update_source', () => {
	function movieTable(): string {
		const ws = loadWorkspace(db, userId);
		const table = ws
			.bases()
			.flatMap((base) => ws.tables(base.id))
			.find((t) => t.name === 'Movies');
		return table?.id ?? '';
	}

	const asked = () =>
		listThreads(db, userId)
			.flatMap((thread) => readActions(db, thread.id))
			.flatMap((action) => action.connection ?? []);

	it('leaves a new link on a card with the old one, and changes nothing before the yes', async () => {
		await linked();
		const answer = await within(tool('update_source', { table: 'Movies', url: `${link}?v=2` }));
		expect(answer.isError, answer.text).toBeFalsy();
		expect(JSON.parse(answer.text)).toMatchObject({
			asked: 'link',
			no_button: expect.stringContaining('the table’s source')
		});
		expect(asked()).toEqual([{ ask: 'link', id: movieTable(), url: `${link}?v=2`, was: link }]);
		expect(readSource(db, userId, movieTable())?.url).toBe(link);
	});

	it('says on the card when the new site means typing the key again', async () => {
		await linked();
		const id = movieTable();
		updateSource(db, userId, id, { auth: 'bearer', secret: 'sealed', hint: 'ed' });
		await within(tool('update_source', { table: 'Movies', url: `${link}?v=2` }));
		await within(tool('update_source', { table: 'Movies', url: 'https://other.example/m.csv' }));
		expect(asked()).toEqual([
			{ ask: 'link', id, url: `${link}?v=2`, was: link },
			{ ask: 'link', id, url: 'https://other.example/m.csv', was: link, losesKey: true }
		]);
	});

	it('leaves a stop on a card, and the table linked before the yes', async () => {
		await linked();
		const answer = await within(tool('update_source', { table: 'Movies', stop: true }));
		expect(answer.isError, answer.text).toBeFalsy();
		expect(JSON.parse(answer.text).no_button).toContain('the table’s source');
		expect(asked()).toEqual([{ ask: 'stop', id: movieTable() }]);
		expect(readSource(db, userId, movieTable())?.url).toBe(link);
	});

	it('answers with the settings it replaced, there being no card to undo them from', async () => {
		await linked();
		const answer = await within(tool('update_source', { table: 'Movies', every: 'day' }));
		expect(JSON.parse(answer.text)).toMatchObject({ was: { every: 'hour', missing: 'remove' } });
		expect(readSource(db, userId, movieTable())?.every).toBe('day');
	});

	it('refuses a link that is none, or the one it has, without a card', async () => {
		await linked();
		for (const url of ['nowhere', link]) {
			const answer = await within(tool('update_source', { table: 'Movies', url }));
			expect(answer.isError, answer.text).toBe(true);
		}
		expect(asked()).toEqual([]);
	});

	it('changes what differs when the rest of the call repeats what the table has', async () => {
		await linked();
		const moved = await within(
			tool('update_source', { table: 'Movies', url: `${link}?v=2`, every: 'hour' })
		);
		expect(moved.isError, moved.text).toBeFalsy();
		expect(asked()).toMatchObject([{ ask: 'link', url: `${link}?v=2` }]);

		const slower = await within(
			tool('update_source', { table: 'Movies', url: link, every: 'day' })
		);
		expect(slower.isError, slower.text).toBeFalsy();
		expect(readSource(db, userId, movieTable())?.every).toBe('day');
		expect(asked()).toHaveLength(1);

		const same = await within(tool('update_source', { table: 'Movies', url: link, every: 'day' }));
		expect(same.isError).toBe(true);
	});

	it('leaves undo on the last write, never on the card', async () => {
		await linked();
		await laterWriteLands();
		await within(tool('update_source', { table: 'Movies', stop: true }));
		const undone = await within(tool('undo', {}));
		expect(JSON.parse(undone.text)).toMatchObject({ undone: 'Add 1 row to Notes' });
	});
});

describe('the yes to a new link', () => {
	const confirm = (table: string) =>
		(PATCH as unknown as (event: RequestEvent) => Promise<Response>)({
			request: new Request('http://torsel.test/', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ url: `${link}?v=2` })
			}),
			params: { table },
			locals: { credential: { user: { id: userId } } }
		} as unknown as RequestEvent);

	it('is refused before the link is saved once the minute’s reads are used, so a paused source keeps its link', async () => {
		const { table } = await within(sourceHost(db, userId).connect(movies()));
		updateSource(db, userId, table, { nextAt: null });
		for (let hit = 0; hit < 19; hit += 1) overLimit('refresh', userId);

		expect((await within(confirm(table))).status).toBe(200);
		expect(readSource(db, userId, table)?.url).toBe(`${link}?v=2`);

		updateSource(db, userId, table, { nextAt: null, url: link });
		await expect(confirm(table)).rejects.toMatchObject({ status: 429 });
		expect(readSource(db, userId, table)).toMatchObject({ url: link, nextAt: null });
	});
});

describe('a slow source fetch', () => {
	it('leaves the account turn free for other writes', async () => {
		await linked('Movies');
		slow.hold = true;
		const fetching = [
			tool('connect_source', { url: link, name: 'Series', key: 'id' }),
			tool('refresh_source', { table: 'Movies' })
		];
		let settled = 0;
		for (const call of fetching) void call.finally(() => (settled += 1));
		await within(laterWriteLands(), 1000);
		expect(settled).toBe(0);
		slow.hold = false;
		slow.release();
		for (const answer of await within(Promise.all(fetching))) {
			expect(answer.isError, answer.text).toBeFalsy();
		}
		const ws = loadWorkspace(db, userId);
		const notes = ws
			.bases()
			.flatMap((base) => ws.tables(base.id))
			.find((t) => t.name === 'Notes');
		expect(ws.rows(notes?.id ?? '').length).toBe(1);
		expect(
			ws
				.bases()
				.flatMap((base) => ws.tables(base.id))
				.map((t) => t.name)
		).toContain('Series');
	});
});

describe("the assistant's source host", () => {
	it('connects and refreshes, and the account turn is free after', async () => {
		const sources = sourceHost(db, userId);
		const made = await within(sources.connect(movies()));
		expect(made.run.ok).toBe(true);
		expect((await within(sources.refresh(made.table))).ok).toBe(true);
		expect(await within(serially(userId, async () => 'free'))).toBe('free');
	});
});
