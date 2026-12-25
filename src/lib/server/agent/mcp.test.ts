import names from '#lib/i18n/names.ts';
import { describe, expect, it, vi } from 'vitest';

import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../core/actions.ts';
import { createUser } from '../auth/accounts.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { loadWorkspace, writeChanges } from '../db/records.ts';
import { toItems } from '../../core/thread.ts';
import { inLocale as shown } from '../../client/summaries.ts';
import { assistant } from '../../i18n/assistant.ts';
import { inLocale } from '../http/locale.ts';
import { callTool } from './mcp.fixture.test.ts';
import type { McpCaller } from './mcp.ts';
import { SQL_LIMITS } from '../sql/pool.ts';
import { serveMcp } from './mcp.ts';
import {
	deleteThread,
	findThread,
	holdsThread,
	listDeletedThreads,
	listThreads,
	purgeThreads,
	readActions,
	readRows,
	restoreThread
} from './threads.ts';

type Database = ReturnType<typeof createDatabase>;

vi.mock('$app/env', () => ({ building: false }));

async function account(): Promise<{ db: Database; userId: string; caller: McpCaller }> {
	const db = createDatabase(':memory:');
	runMigrations(db);
	const user = await createUser(db, 'me@example.com', 'correct horse');

	const ws = loadWorkspace(db, user.id);
	const base = createBase(ws, 'Films');
	writeChanges(db, { user: user.id, path: 'mcp' }, ws, base.changes);
	const table = createTable(
		ws,
		base.id,
		'Movies',
		[
			{ name: 'Title', type: 'text' },
			{ name: 'Genre', type: 'choice' }
		],
		() => defaultViews(names.en)
	);
	writeChanges(db, { user: user.id, path: 'mcp' }, ws, table.changes);

	return {
		db,
		userId: user.id,
		caller: { userId: user.id, tokenId: 'test', label: 'Test', access: 'write' }
	};
}

const titleOf = (ws: ReturnType<typeof loadWorkspace>, table: string): string =>
	ws.fields(table).find((field) => field.name === 'Title')?.id ?? '';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function rpc(method: string, params: unknown): Request {
	return new Request('http://torsel.test/api/mcp', {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
	});
}

// A 2025-era answer comes as one SSE event or as JSON.
async function message(response: Response): Promise<{ result?: unknown; error?: unknown }> {
	const body = await response.text();
	return JSON.parse(body.startsWith('{') ? body : (/^data: (.*)$/mu.exec(body)?.[1] ?? ''));
}

// The body arrives after `delay`, as from a slow network.
function call(name: string, args: unknown, delay = 0): Request {
	const body = new TextEncoder().encode(
		JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name, arguments: args }
		})
	);
	return new Request('http://torsel.test/api/mcp', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream'
		},
		body: new ReadableStream({
			async pull(controller) {
				await pause(delay);
				controller.enqueue(body);
				controller.close();
			}
		}),
		duplex: 'half'
	} as RequestInit);
}

async function result(response: Response): Promise<{ isError?: boolean; text: string }> {
	const { result: answer } = (await message(response)) as {
		result: { isError?: boolean; content: { text: string }[] };
	};
	return { isError: answer.isError, text: answer.content[0].text };
}

describe('mcp', () => {
	it('keeps every write of concurrent calls', async () => {
		const { db, userId, caller } = await account();
		const genres = Array.from({ length: 12 }, (_, index) => `Genre ${index}`);

		const answers = await Promise.all(
			genres.map((genre, index) =>
				serveMcp(
					db,
					caller,
					call(
						'add_rows',
						{ base: 'Films', table: 'Movies', rows: [{ Title: genre, Genre: genre }] },
						(genres.length - index) * 5
					),
					'test'
				).then(result)
			)
		);

		expect(answers.filter((answer) => answer.isError)).toEqual([]);
		const ws = loadWorkspace(db, userId);
		const table = ws.tables(ws.bases()[0].id)[0];
		const genre = ws.fields(table.id).find((field) => field.name === 'Genre');
		expect(genre?.choices.map((choice) => choice.name).toSorted()).toEqual(genres.toSorted());
		expect(ws.rows(table.id)).toHaveLength(12);
	});

	it('answers a write with the rows as stored, computed fields included, and a link', async () => {
		const { db, userId, caller } = await account();
		const run = async (name: string, args: Record<string, unknown>) => {
			const answer = await result(await serveMcp(db, caller, call(name, args), 'test'));
			expect(answer.isError, answer.text).toBeUndefined();
			return JSON.parse(answer.text) as Record<string, unknown>;
		};

		const days = await run('create_table', {
			name: 'Days',
			fields: [{ name: 'Day', type: 'text' }]
		});
		await run('add_rows', { table: 'Days', rows: [{ Day: '2026-12-22' }] });
		const made = await run('create_table', {
			name: 'Meals',
			fields: [
				{ name: 'Food', type: 'text' },
				{ name: 'Kcal', type: 'number' },
				{ name: 'Kind', type: 'choices' },
				{ name: 'Day', type: 'link', target: 'Days' }
			]
		});
		await run('add_field', {
			table: 'Meals',
			name: 'Double',
			type: 'formula',
			formula: '"Kcal" * 2'
		});
		const link = `http://torsel.test/app/t/${String(made.id)}`;

		const added = await run('add_rows', {
			table: 'Meals',
			rows: [{ Food: 'Rice', Kcal: 200, Kind: ['lunch'], Day: '2026-12-22' }, { Food: 'Tea' }]
		});
		const [rice, tea] = added.added as string[];
		expect(added.url).toBe(link);
		expect(added.written).toEqual([
			{ _id: rice, Food: 'Rice', Kcal: 200, Kind: ['lunch'], Day: '2026-12-22', Double: 400 },
			{ _id: tea, Food: 'Tea' }
		]);

		const changed = await run('update_rows', {
			table: 'Meals',
			updates: [{ id: tea, values: { Kcal: 5 } }]
		});
		expect(changed.written).toEqual([{ _id: tea, Food: 'Tea', Kcal: 5, Double: 10 }]);

		const limits = { ...SQL_LIMITS };
		// No time at all: the worker is stopped before it answers.
		Object.assign(SQL_LIMITS, { backstop: 0 });
		try {
			const late = await run('update_rows', {
				table: 'Meals',
				updates: [{ id: tea, values: { Kcal: 6 } }]
			});
			expect(late).toMatchObject({ uncomputed: ['Double'], url: link });
		} finally {
			Object.assign(SQL_LIMITS, limits);
		}

		const view = await run('create_view', {
			table: 'Meals',
			name: 'Big',
			type: 'grid',
			config: {}
		});
		expect(view.url).toBe(`${link}/${String(view.id)}`);
		const removed = await run('delete_rows', { table: 'Meals', ids: [tea] });
		expect(removed).toMatchObject({ url: link });
		expect(removed).not.toHaveProperty('written');
		expect(await run('delete', { id: made.id })).not.toHaveProperty('url');

		expect(loadWorkspace(db, userId).tables(String(days.base))).toHaveLength(2);
	});

	it('takes back its own changes, last first, and leaves what was changed since', async () => {
		const { db, userId, caller } = await account();
		const run = async (name: string, args: Record<string, unknown>) => {
			const answer = await result(await serveMcp(db, caller, call(name, args), 'test'));
			return answer.isError ? { error: answer.text } : JSON.parse(answer.text);
		};
		const titles = async () =>
			(await run('query', { sql: 'select "Title", "Genre" from "Movies" order by "Title"' })).rows;

		const added = await run('add_rows', {
			table: 'Movies',
			rows: [{ Title: 'Heat', Genre: 'crime' }, { Title: 'Ran' }]
		});
		const [heat, ran] = added.added as string[];
		await run('update_rows', {
			table: 'Movies',
			updates: [{ id: heat, values: { Title: 'Heat (1995)' } }]
		});
		await run('delete_rows', { table: 'Movies', ids: [ran] });

		expect(await run('undo', {})).toMatchObject({
			undone: 'Delete 1 row from Movies',
			earlier: ['Change 1 row in Movies', 'Add 2 rows to Movies']
		});
		expect(await run('undo', {})).toMatchObject({ written: [{ _id: heat, Title: 'Heat' }] });
		expect(await titles()).toEqual([
			['Heat', 'crime'],
			['Ran', null]
		]);

		// The person fixes a title in the app before asking for the add to be taken back.
		const ws = loadWorkspace(db, userId);
		const table = ws.tables(ws.bases()[0].id)[0];
		writeChanges(
			db,
			{ user: userId, path: 'mcp' },
			ws,
			updateRecord(ws, ran, { [titleOf(ws, table.id)]: 'Ran (1985)' })
		);
		expect(await run('undo', {})).toMatchObject({
			undone: 'Add 2 rows to Movies',
			kept: ['"Ran (1985)" in Movies (Title)']
		});
		expect(await titles()).toEqual([['Ran (1985)', null]]);
		expect(await run('undo', {})).toEqual({
			error: 'nothing to undo: no change made with this connection still stands'
		});

		const [thread] = listThreads(db, userId);
		expect(readActions(db, thread.id).map((action) => action.status)).toEqual([
			'undone',
			'undone',
			'undone'
		]);
	});

	it('takes back the choice it added and leaves the one added since', async () => {
		const { db, userId, caller } = await account();
		const add = (genre: string) =>
			serveMcp(
				db,
				caller,
				call('add_rows', {
					base: 'Films',
					table: 'Movies',
					rows: [{ Title: genre, Genre: genre }]
				}),
				'test'
			).then(result);
		await add('crime');
		await add('drama');
		const ws = loadWorkspace(db, userId);
		const table = ws.tables(ws.bases()[0].id)[0].id;
		const genre = ws.fields(table).find((field) => field.name === 'Genre');
		const choices = [...(genre?.choices ?? []), { name: 'western', color: null }];
		writeChanges(
			db,
			{ user: userId, path: 'mcp' },
			ws,
			updateRecord(ws, String(genre?.id), { choices })
		);

		const undone = await serveMcp(db, caller, call('undo', {}), 'test').then(result);
		expect(JSON.parse(undone.text)).not.toHaveProperty('kept');
		const after = loadWorkspace(db, userId).field(String(genre?.id))?.choices;
		expect(after?.map((choice) => choice.name)).toEqual(['crime', 'western']);
	});

	it('takes back the last change of all, whichever conversation holds it', async () => {
		const { db, userId, caller } = await account();
		const run = (name: string, args: unknown) =>
			serveMcp(db, caller, call(name, args), 'test').then(result);
		const add = (title: string) =>
			run('add_rows', { base: 'Films', table: 'Movies', rows: [{ Title: title }] });
		await add('Heat');
		await add('Ran');
		deleteThread(db, listThreads(db, userId)[0].id);
		await add('Dune');

		await run('undo', {});
		const ws = loadWorkspace(db, userId);
		const table = ws.tables(ws.bases()[0].id)[0].id;
		expect(ws.rows(table).map((row) => ws.rowTitle(row.id))).toEqual(['Heat', 'Ran']);
	});

	it('stores summaries the app words in French, though a tool sends no language', async () => {
		const { db, userId, caller } = await account();
		const run = async (name: string, args: unknown) =>
			JSON.parse((await callTool(db, caller, name, args)).text);

		const { added } = await run('add_rows', { table: 'Movies', rows: [{ Title: 'Heat' }] });
		await run('update_rows', {
			table: 'Movies',
			updates: [{ id: added[0], values: { Title: 'Ran' } }]
		});
		await run('update_field', { table: 'Movies', field: 'Genre', name: 'Kind' });

		const [thread] = listThreads(db, userId);
		expect(
			readActions(db, thread.id).map((action) => inLocale('fr', () => shown(action.summary)))
		).toEqual(
			inLocale('fr', () => [
				assistant.addRows(1, 'Movies'),
				assistant.changeRows(1, 'Movies'),
				assistant.changeField('Genre', 'Movies')
			])
		);
	});

	it('lists as earlier only the writes made just before, not older ones', async () => {
		const { db, caller } = await account();
		const run = async (name: string, args: unknown) =>
			JSON.parse((await callTool(db, caller, name, args)).text);
		const add = (title: string) => run('add_rows', { table: 'Movies', rows: [{ Title: title }] });

		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
		try {
			await add('Heat');
			vi.advanceTimersByTime(5 * 60_000);
			await add('Ran');
			vi.advanceTimersByTime(20_000);
			await add('Alien');

			expect((await run('undo', {})).earlier).toEqual(['Add 1 row to Movies']);
			expect(await run('undo', {})).not.toHaveProperty('earlier');
		} finally {
			vi.useRealTimers();
		}
	});

	it('keeps a table it made once that table holds rows of someone else', async () => {
		const { db, userId, caller } = await account();
		const run = async (name: string, args: Record<string, unknown>) => {
			const answer = await result(await serveMcp(db, caller, call(name, args), 'test'));
			return answer.isError ? { error: answer.text } : JSON.parse(answer.text);
		};
		const made = await run('create_table', {
			name: 'Weights',
			fields: [
				{ name: 'Weight', type: 'number' },
				{ name: 'Double', type: 'formula', formula: 'Weight * 2' },
				{ name: 'Note', type: 'text' }
			]
		});

		const ws = loadWorkspace(db, userId);
		const theirs = insertRows(ws, String(made.id), [{}]);
		writeChanges(db, { user: userId, path: 'mcp' }, ws, theirs.changes);

		expect(await run('undo', {})).toHaveProperty('kept');
		const after = loadWorkspace(db, userId);
		expect(after.table(String(made.id))).toBeDefined();
		expect(after.fields(String(made.id)).map((field) => field.name)).toEqual([
			'Weight',
			'Double',
			'Note'
		]);
		expect(after.rows(String(made.id))).toHaveLength(1);
	});

	it('keeps the undo of a deleted conversation for 30 days, and restores it', async () => {
		const { db, userId, caller } = await account();
		const add = (title: string): Promise<unknown> =>
			serveMcp(
				db,
				caller,
				call('add_rows', { base: 'Films', table: 'Movies', rows: [{ Title: title }] }),
				'test'
			).then(result);
		for (const title of ['Heat', 'Alien', 'Dune']) await add(title);
		const [thread] = listThreads(db, userId);
		expect(readActions(db, thread.id)).toHaveLength(3);

		const deletedAt = new Date();
		const later = (days: number): Date => new Date(deletedAt.getTime() + days * 86_400_000);
		deleteThread(db, thread.id, deletedAt);
		expect(listThreads(db, userId)).toEqual([]);
		expect(findThread(db, userId, thread.id)).toBeUndefined();
		expect(holdsThread(db, userId, thread.id)).toBe(true);
		expect(holdsThread(db, 'someone else', thread.id)).toBe(false);
		expect(listDeletedThreads(db, userId, later(29))).toEqual([
			{ id: thread.id, title: thread.title, deletedAt: deletedAt.getTime() }
		]);
		expect(purgeThreads(db, later(29))).toBe(0);

		await add('Ran');
		const [next] = listThreads(db, userId);
		expect(next.id).not.toBe(thread.id);
		expect(readActions(db, next.id)).toHaveLength(1);

		expect(restoreThread(db, 'someone else', thread.id)).toBe(false);
		expect(restoreThread(db, userId, thread.id)).toBe(true);
		expect(listThreads(db, userId)).toHaveLength(2);
		expect(readActions(db, thread.id)).toHaveLength(3);
		expect(purgeThreads(db, later(400))).toBe(0);

		deleteThread(db, thread.id, deletedAt);
		expect(listDeletedThreads(db, userId, later(30))).toEqual([]);
		expect(purgeThreads(db, later(30))).toBe(1);
		expect(readActions(db, thread.id)).toEqual([]);
	});

	it('undoes a table deleted by a tool, its rows with it', async () => {
		const { db, userId, caller } = await account();
		const before = loadWorkspace(db, userId);
		const table = before.tables(before.bases()[0].id)[0].id;
		await serveMcp(
			db,
			caller,
			call('add_rows', { base: 'Films', table: 'Movies', rows: [{ Title: 'Heat' }] }),
			'test'
		).then(result);
		await serveMcp(db, caller, call('delete', { base: 'Films', id: table }), 'test').then(result);
		const gone = loadWorkspace(db, userId);
		expect(gone.table(table)).toBeUndefined();

		const action = readActions(db, listThreads(db, userId)[0].id).at(-1);
		writeChanges(db, { user: userId, path: 'device' }, gone, action?.before ?? []);

		expect(loadWorkspace(db, userId).table(table)?.name).toBe('Movies');
		expect(loadWorkspace(db, userId).rows(table)).toHaveLength(1);
	});

	it("shows each write as an undoable change in the token's own conversation, reads none", async () => {
		const { db, userId, caller } = await account();
		await serveMcp(db, caller, call('list_bases', {}), 'test');
		expect(listThreads(db, userId)).toEqual([]);

		await serveMcp(
			db,
			caller,
			call('add_rows', { base: 'Films', table: 'Movies', rows: [{ Title: 'Heat' }] }),
			'test'
		).then(result);
		const ws = loadWorkspace(db, userId);
		const table = ws.tables(ws.bases()[0].id)[0];
		const [row] = ws.rows(table.id);
		await serveMcp(
			db,
			caller,
			call('update_rows', {
				base: 'Films',
				table: 'Movies',
				updates: [{ id: row.id, values: { Title: 'Ronin' } }]
			}),
			'test'
		).then(result);

		const [listed] = listThreads(db, userId);
		expect(listed).toMatchObject({ title: 'Test', kind: 'tool' });
		expect(listThreads(db, userId)).toHaveLength(1);
		const actions = readActions(db, listed.id);
		expect(actions.map((action) => [action.summary, action.status])).toEqual([
			['Add 1 row to Movies', 'applied'],
			['Change 1 row in Movies', 'applied']
		]);
		const items = toItems(readRows(db, listed.id), actions);
		expect(items.map((item) => item.kind)).toEqual(['change', 'change']);
		expect(actions[1].before).toEqual([
			expect.objectContaining({
				id: row.id,
				set: expect.objectContaining({ [titleOf(ws, table.id)]: 'Heat' })
			})
		]);
	});

	it('lets a quick call through while a slow one is still uploading', async () => {
		const { db, caller } = await account();
		const finished: string[] = [];

		const slow = serveMcp(db, caller, call('list_bases', {}, 300), 'test').then(() =>
			finished.push('slow')
		);
		await pause(20);
		await serveMcp(db, caller, call('list_bases', {}), 'test').then(() => finished.push('quick'));
		await slow;

		expect(finished).toEqual(['quick', 'slow']);
	});

	it('answers a body that is not JSON with a parse error', async () => {
		const { db, caller } = await account();

		const response = await serveMcp(
			db,
			caller,
			new Request('http://torsel.test/api/mcp', {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					accept: 'application/json, text/event-stream'
				},
				body: '{"jsonrpc":'
			}),
			'test'
		);

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: { code: -32700 } });
	});

	it('refuses a page from another site, and serves its own and a client without one', async () => {
		const { db, caller } = await account();
		const from = (origin: string | null): Request => {
			const request = call('list_bases', {});
			if (origin !== null) request.headers.set('origin', origin);
			return request;
		};

		expect((await serveMcp(db, caller, from('https://evil.example'), 'test')).status).toBe(403);
		expect((await serveMcp(db, caller, from('null'), 'test')).status).toBe(403);
		expect((await serveMcp(db, caller, from('http://torsel.test'), 'test')).status).toBe(200);
		expect((await serveMcp(db, caller, from(null), 'test')).status).toBe(200);
	});

	it('answers GET and DELETE with 405, as a stateless server', async () => {
		const { db, caller } = await account();

		for (const method of ['GET', 'DELETE']) {
			const response = await serveMcp(
				db,
				caller,
				new Request('http://torsel.test/api/mcp', {
					method,
					headers: { accept: 'application/json, text/event-stream' }
				}),
				'test'
			);
			expect(response.status).toBe(405);
		}
	});

	it('shows a read token only the tools that read, and refuses it the rest', async () => {
		const { db, userId } = await account();
		const reader: McpCaller = { userId, tokenId: 'reader', label: 'Reader', access: 'read' };

		const listed = await serveMcp(db, reader, rpc('tools/list', {}), 'test');
		const { tools } = (await message(listed)).result as { tools: { name: string }[] };
		expect(tools.map((tool) => tool.name)).toEqual([
			'list_bases',
			'describe_base',
			'query',
			'get_photo',
			'list_services'
		]);

		const refused = await serveMcp(
			db,
			reader,
			call('add_rows', { base: 'Films', table: 'Movies', rows: [{ Title: 'Heat' }] }),
			'test'
		);
		expect(await message(refused)).toMatchObject({ error: { message: 'Tool add_rows not found' } });
		const ws = loadWorkspace(db, userId);
		expect(ws.rows(ws.tables(ws.bases()[0].id)[0].id)).toEqual([]);
	});

	it('caps the calls a token makes in a minute', async () => {
		const { db, userId } = await account();
		vi.stubEnv('TORSEL_MCP_CALLS_PER_MINUTE', '2');
		try {
			const caller: McpCaller = { userId, tokenId: 'busy', label: 'Busy', access: 'write' };
			const answers = [];
			for (let index = 0; index < 3; index += 1) {
				answers.push(await result(await serveMcp(db, caller, call('list_bases', {}), 'test')));
			}

			expect(answers.map((answer) => answer.isError ?? false)).toEqual([false, false, true]);
			expect(answers[2].text).toMatch(/more than 2 calls in the last minute; wait/u);
			const other: McpCaller = { userId, tokenId: 'calm', label: 'Calm', access: 'write' };
			expect(await result(await serveMcp(db, other, call('list_bases', {}), 'test'))).toMatchObject(
				{
					isError: undefined
				}
			);
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
