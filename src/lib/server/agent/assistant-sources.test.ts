import type { Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { createUser } from '../auth/accounts.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { loadWorkspace } from '../db/records.ts';
import type { Assistant } from './turn.fixture.test.ts';
import { assistantFor } from './turn.fixture.test.ts';

let server: Server;
let url: string;
let films: string[];
let db: Database;
let userId: string;
let assistant: Assistant;

beforeAll(async () => {
	process.env.TORSEL_FETCH_PRIVATE = '1';
	process.env.TORSEL_SECRETS_KEY = 'a'.repeat(64);
	server = createServer((_request, response) => {
		response.writeHead(200, { 'content-type': 'text/csv' });
		response.end(`id,Title\n${films.map((title, at) => `${at},${title}\n`).join('')}`);
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/movies.csv`;
	assistant = await assistantFor(
		() => db,
		() => userId
	);
});

afterAll(() => {
	assistant.close();
	server.close();
	delete process.env.TORSEL_FETCH_PRIVATE;
});

beforeEach(async () => {
	db = createDatabase(':memory:');
	runMigrations(db);
	userId = (await createUser(db, 'me@example.com', 'correct horse')).id;
	films = ['Alien', 'Heat'];
});

const tool = (id: string, name: string, input: unknown) => [
	{ type: 'tool' as const, id, name, input }
];

const count = (id: string) => tool(id, 'query', { sql: 'select Title from "Movies" order by 1' });

const connect = (base?: string) =>
	tool('toolu_connect', 'connect_source', { url, name: 'Movies', key: 'id', base });

it('reads the rows of a table it linked or refreshed in the same reply', async () => {
	const [linked, first] = await assistant.say(`link ${url} and count the films`, [
		connect(),
		count('toolu_first')
	]);
	expect(linked.isError, linked.content).toBe(false);
	expect(first.content).toContain('Alien');
	expect(first.content).toContain('Heat');

	films = ['Alien', 'Heat', 'Dune'];
	const [refreshed, second] = await assistant.say('refresh it and tell me what is new', [
		tool('toolu_refresh', 'refresh_source', { table: 'Movies' }),
		count('toolu_second')
	]);
	expect(refreshed).toMatchObject({ isError: false, pull: true });
	expect(second.content).toContain('Dune');
});

it('keeps the undo of a table it linked, its rows read back', async () => {
	const [linked] = await assistant.say(`link ${url}`, [connect()]);
	const table = (JSON.parse(linked.content) as { id: string }).id;
	expect(linked.action?.before.find((change) => change.id === table)?.set._del).toBe(true);
});

it('links a table into a space it made in the same reply', async () => {
	const [, linked] = await assistant.say(`make a space Cinema and link ${url} there`, [
		tool('toolu_base', 'create_base', { name: 'Cinema' }),
		connect('Cinema')
	]);
	expect(linked.isError, linked.content).toBe(false);
	const ws = loadWorkspace(db, userId);
	const cinema = ws.bases().find((base) => base.name === 'Cinema');
	expect(ws.tables(cinema?.id ?? '').map((table) => table.name)).toEqual(['Movies']);
});
