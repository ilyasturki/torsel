import type { Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
import { callTool, within } from './mcp.fixture.test.ts';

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
	return callTool(db, caller, name, args);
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

	it('update_source stop resolves, and a later write too', async () => {
		await linked();
		const answer = await within(tool('update_source', { table: 'Movies', stop: true }));
		expect(answer.isError, answer.text).toBeFalsy();
		await laterWriteLands();
	});

	it('update_source with a new link resolves, and a later write too', async () => {
		await linked();
		const answer = await within(tool('update_source', { table: 'Movies', url: `${link}?v=2` }));
		expect(answer.isError, answer.text).toBeFalsy();
		await laterWriteLands();
	});
});

describe('update_source with a new link', () => {
	function movieTable(): string {
		const ws = loadWorkspace(db, userId);
		const table = ws
			.bases()
			.flatMap((base) => ws.tables(base.id))
			.find((t) => t.name === 'Movies');
		return table?.id ?? '';
	}

	function refreshes(count: number): void {
		for (let hit = 0; hit < count; hit += 1) overLimit('refresh', userId);
	}

	it('is refused before the link is saved once the minute’s reads are used, so a paused source keeps its link', async () => {
		await linked();
		const table = movieTable();
		updateSource(db, userId, table, { nextAt: null });
		refreshes(20);
		const answer = await within(tool('update_source', { table: 'Movies', url: `${link}?v=2` }));
		expect(answer.isError).toBe(true);
		expect(answer.text).toContain('too many links read');
		const source = readSource(db, userId, table);
		expect(source?.url).toBe(link);
		expect(source?.nextAt).toBeNull();
	});

	it('takes one read from the minute’s budget: the last one left saves and reads the link', async () => {
		await linked();
		const table = movieTable();
		refreshes(19);
		const answer = await within(tool('update_source', { table: 'Movies', url: `${link}?v=2` }));
		expect(answer.isError, answer.text).toBeFalsy();
		expect(readSource(db, userId, table)?.url).toBe(`${link}?v=2`);
	});
});

describe('a slow source fetch', () => {
	it('leaves the account turn free for other writes', async () => {
		await linked('Movies');
		await linked('Films');
		slow.hold = true;
		const fetching = [
			tool('connect_source', { url: link, name: 'Series', key: 'id' }),
			tool('refresh_source', { table: 'Movies' }),
			tool('update_source', { table: 'Films', url: `${link}?v=2` })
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
	it('connects, refreshes and stops, and the account turn is free after', async () => {
		const sources = sourceHost(db, userId);
		const made = await within(sources.connect(movies()));
		expect(made.run.ok).toBe(true);
		expect((await within(sources.refresh(made.table))).ok).toBe(true);
		await within(sources.stop(made.table));
		expect(await within(serially(userId, async () => 'free'))).toBe('free');
	});
});
