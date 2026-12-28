import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBase, createTable, defaultViews, insertRows } from '../../core/actions.ts';
import names from '../../i18n/names.ts';
import { createUser } from '../auth/accounts.ts';
import { storageLimit } from '../config.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { loadWorkspace, writeChanges } from '../db/records.ts';
import { storeImage } from '../images/ingest.ts';
import { png } from '../images/pixels.fixture.test.ts';
import { readRows } from './threads.ts';
import type { Assistant } from './turn.fixture.test.ts';
import { assistantFor } from './turn.fixture.test.ts';

let db: Database;
let userId: string;
let chat: Assistant;

beforeEach(async () => {
	db = createDatabase(':memory:');
	runMigrations(db);
	userId = (await createUser(db, 'me@example.com', 'correct horse')).id;
	const ws = loadWorkspace(db, userId);
	const base = createBase(ws, 'Gym');
	writeChanges(db, { user: userId, path: 'mcp' }, ws, base.changes);
	const table = createTable(
		ws,
		base.id,
		'Lifts',
		[
			{ name: 'Exercise', type: 'text' },
			{ name: 'Photo', type: 'image' }
		],
		() => defaultViews(names.en)
	);
	writeChanges(db, { user: userId, path: 'mcp' }, ws, table.changes);
	const [exercise, photo] = table.fieldIds;
	const image = storeImage(db, userId, base.id, png(40, 30), storageLimit());
	writeChanges(
		db,
		{ user: userId, path: 'mcp' },
		ws,
		insertRows(ws, table.id, [{ [exercise]: 'Squat', [photo]: [image] }]).changes
	);
	chat = await assistantFor(
		() => db,
		() => userId
	);
});

afterEach(() => chat.close());

const use = (id: string, name: string, input: unknown) => [
	{ type: 'tool' as const, id, name, input }
];

const add = (id: string, exercise: string) =>
	use(id, 'add_rows', { table: 'Lifts', rows: [{ Exercise: exercise }] });

describe('the chat', () => {
	it('takes back its own changes, the last one first', async () => {
		await chat.say('log two lifts', [add('toolu_one', 'Bench'), add('toolu_two', 'Row')]);
		const results = await chat.say(
			'undo both',
			[use('toolu_u1', 'undo', {}), use('toolu_u2', 'undo', {})],
			chat.thread()
		);
		expect(results.map((result) => result.effect)).toEqual([
			{ kind: 'undo', id: 'toolu_two' },
			{ kind: 'undo', id: 'toolu_one' }
		]);
		expect(results.map((result) => result.action)).toEqual([null, null]);
	});

	it('shows the model a stored photo', async () => {
		const [result] = await chat.say('what is on the photo of my squat?', [
			use('toolu_photo', 'get_photo', { table: 'Lifts', row: 'Squat', field: 'Photo' })
		]);
		expect(result.isError).toBe(false);
		expect(result.content).not.toContain('base64');
		const [, followUp] = await chat.sent();
		expect(JSON.stringify(followUp.messages)).toContain('"type":"image"');
		expect(JSON.stringify(readRows(db, chat.thread()))).toContain('"media_type":"image/');
	});

	it('has the MCP tools, plus what only the app can do', async () => {
		await chat.say('hello', []);
		const [request] = await chat.sent();
		const tools = request.tools.map((tool) => tool.name);
		expect(tools).toEqual(
			expect.arrayContaining(['undo', 'get_photo', 'open', 'export', 'import_file', 'ask'])
		);
		expect(tools).not.toContain('add_photo');
	});

	// The one failed conversation: exercises to add and rename, then "where is the list?".
	it('adds and renames choices without resending them, and shows the table asked about', async () => {
		const results = await chat.say('more exercises, and where can I see them?', [
			use('toolu_day', 'add_field', {
				table: 'Lifts',
				name: 'Day',
				type: 'choice',
				choices: ['Push', 'Raise']
			}),
			use('toolu_more', 'update_field', {
				table: 'Lifts',
				field: 'Day',
				rename_choices: { Raise: 'Dumbbell Raise' },
				add_choices: ['Legs']
			}),
			use('toolu_show', 'open', { table: 'Lifts' })
		]);
		expect(results.map((result) => result.isError)).toEqual([false, false, false]);
		expect(results[1].action?.changes).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					set: expect.objectContaining({
						choices: ['Push', 'Dumbbell Raise', 'Legs'].map((name) =>
							expect.objectContaining({ name })
						)
					})
				})
			])
		);
		expect(results[2].effect).toMatchObject({ kind: 'open' });
	});
});
