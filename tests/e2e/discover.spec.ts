import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { APIRequestContext, BrowserContext } from '@playwright/test';

import { approveCards, mcp } from '../../scripts/discover/client.ts';
import type { Call, Client } from '../../scripts/discover/client.ts';
import { make, remove } from '../../scripts/discover/make.ts';

import type { Account } from './harness.ts';
import { expect, newAccount, ownerToken, signIn, test } from './harness.ts';

const LINKS = process.env.TORSEL_TEST_SOURCES ?? '';

type Table = { id: string; name: string; rows: number };
type Listed = { id: string; name: string; tables: Table[] };

async function token(request: APIRequestContext, base: string): Promise<Client> {
	const response = await request.post('/api/auth/tokens', {
		data: { label: 'Discover', access: 'write', expiresInDays: 1 }
	});
	expect(response.status(), await response.text()).toBe(201);
	return mcp(base, ((await response.json()) as { token: string }).token);
}

async function setUp(context: BrowserContext, account: Account, baseURL: string, record: string) {
	await signIn(context, account);
	const key = randomUUID().slice(0, 8);
	await context.request.post(`${LINKS}/__set?key=${key}`, {
		data: {
			'/holidays': {
				type: 'application/json',
				body: JSON.stringify([{ date: '2027-01-01', name: 'New Year', localName: 'Jour de l’an' }])
			}
		}
	});
	const device = await ownerToken(context.request, account);
	const options = {
		holidays: `${LINKS}/${key}/holidays`,
		species: false,
		record,
		approve: () => approveCards(baseURL, device)
	};
	return { call: await token(context.request, baseURL), options };
}

const spaces = async (call: Call) => (await call('list_bases', {})).bases as Listed[];
const named = async (call: Call, name: string) =>
	(await spaces(call)).find((space) => space.name === name)!;
const contents = async (call: Call, base: string) => ({
	schema: await call('describe_base', { base }),
	rows: await Promise.all(
		(await named(call, base)).tables.map((table) =>
			call('query', { base, sql: `select * from "${table.name}" order by "_id"` })
		)
	)
});

const ALL = [
	'Pièces',
	'Budget maison',
	'Artisans',
	'Travaux',
	'Tâches',
	'Ménage',
	'Plantes',
	'Électricité',
	'Jours fériés'
];

/** The network gone just after the server did the `deletes`th deletion: its answer is lost. */
function cutAfter(call: Client, deletes: number): Client {
	let seen = 0;
	const cut: Call = async (name, args) => {
		const result = await call(name, args);
		if (name === 'delete' && ++seen === deletes) throw new Error('TEST the network cut');
		return result;
	};
	return Object.assign(cut, { filled: call.filled });
}

test.beforeEach(({ viewport: _viewport }, info) => {
	test.skip(info.project.name !== 'desktop', 'no screen in it');
	test.slow();
});

test('the showcase space is made once by a token, and removed without touching the rest', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	await call('create_table', {
		base: 'TEST own',
		name: 'TEST mine',
		fields: [{ name: 'Name', type: 'text' }]
	});
	const before = await spaces(call);

	expect(await make(call, 'fr', options)).toMatchObject({ already: false, problems: [] });
	const made = await spaces(call);
	const space = made.find((one) => one.name === 'Découvrir')!;
	expect(space.tables.map((table) => [table.name, table.rows > 0])).toEqual(
		ALL.map((name) => [name, true])
	);

	const again = await token(context.request, baseURL!);
	expect(await make(again, 'fr', options)).toMatchObject({ already: true });
	expect(await spaces(again)).toEqual(made);

	await again('create_table', {
		base: 'Découvrir',
		name: 'TEST kept',
		fields: [{ name: 'Name', type: 'text' }]
	});
	expect((await remove(again, options)).kept).toEqual(['TEST kept']);
	const left = await named(again, 'Découvrir');
	expect(left.tables.map((table) => table.name)).toEqual(['TEST kept']);

	await again('delete', { base: 'Découvrir', id: left.tables[0]!.id });
	await remove(again, options);
	expect(await spaces(again)).toEqual(before);
});

test('a token alone is told what to approve, can’t approve it, and run again finishes', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	const { approve, ...mine } = options;
	const hosts = ['api.inaturalist.org', new URL(mine.holidays).host];

	// Refused before anything is called, so no real site hears of this run.
	expect(await make(call, 'fr', { ...mine, species: true })).toMatchObject({
		held: hosts,
		problems: []
	});
	const left = ALL.filter((name) => name !== 'Jours fériés');
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(left);

	const minted = await context.request.post('/api/auth/tokens', {
		data: { label: 'Agent', access: 'write', expiresInDays: 1 }
	});
	const { token: agent } = (await minted.json()) as { token: string };
	const threads = (await (await context.request.get('/api/ai/threads')).json()) as { id: string }[];
	let cards = 0;
	for (const { id } of threads) {
		const { actions } = (await (await context.request.get(`/api/ai/threads/${id}`)).json()) as {
			actions: { id: string; connection: { ask: string } | null }[];
		};
		for (const card of actions.filter((one) => one.connection?.ask === 'reach')) {
			const tried = await context.request.post(`/api/ai/threads/${id}/actions/${card.id}`, {
				headers: { authorization: `Bearer ${agent}` }
			});
			expect(tried.status()).toBe(403);
			cards += 1;
		}
	}
	expect(cards).toBe(2);
	expect(await make(call, 'fr', mine)).toMatchObject({ held: [hosts[1]] });

	await approve();
	expect(await make(call, 'fr', mine)).toMatchObject({ held: [], problems: [] });
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(ALL);
});

test('another account’s token leaves the record of what was made alone', async ({
	browser,
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await make(call, 'fr', options);
	const record = readFileSync(options.record, 'utf8');
	const other = await browser.newContext({ baseURL });
	await signIn(other, newAccount());
	expect((await remove(await token(other.request, baseURL!), options)).removed).toEqual([]);
	expect(readFileSync(options.record, 'utf8')).toBe(record);
	await other.close();
});

test('a space of that name that the script did not make is never written to nor removed', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'Découvrir' });
	await call('create_table', {
		base: 'Découvrir',
		name: 'Électricité',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Consommation', type: 'number' }
		]
	});
	await call('add_rows', {
		base: 'Découvrir',
		table: 'Électricité',
		rows: [{ Date: '2026-01-01', Consommation: 12 }]
	});
	await call('create_table', {
		base: 'Découvrir',
		name: 'Pièces',
		fields: [{ name: 'TEST other', type: 'text' }]
	});
	const before = await spaces(call);
	const theirs = await contents(call, 'Découvrir');

	await expect(make(call, 'fr', options)).rejects.toThrow(/Découvrir.*did not make/u);
	expect(await spaces(call)).toEqual(before);
	expect(await contents(call, 'Découvrir')).toEqual(theirs);

	expect((await remove(call, options)).removed).toEqual([]);
	expect(await spaces(call)).toEqual(before);
	expect(await contents(call, 'Découvrir')).toEqual(theirs);
});

test('a table the person added to is left, with the tables it reads', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await make(call, 'fr', options);
	await call('add_rows', {
		base: 'Découvrir',
		table: 'Ménage',
		rows: [{ Date: '2026-01-01' }]
	});
	await call('add_field', {
		base: 'Découvrir',
		table: 'Électricité',
		name: 'TEST note',
		type: 'text'
	});

	const { removed, kept } = await remove(call, options);
	expect(kept).toEqual([
		'Pièces',
		'Budget maison',
		'Artisans',
		'Travaux',
		'Tâches',
		'Ménage',
		'Électricité'
	]);
	expect(removed).toEqual(['Plantes', 'Jours fériés']);
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(kept);
	await expect(make(call, 'fr', options)).rejects.toThrow(/removed and the rest kept/u);
});

test('when it is the only space, its tables go and it stays', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await make(call, 'fr', options);
	for (const space of await spaces(call)) {
		if (space.name !== 'Découvrir') await call('delete', { id: space.id });
	}

	expect(await remove(call, options)).toMatchObject({ removed: ALL, kept: [], emptied: true });
	expect((await spaces(call)).map((space) => [space.name, space.tables])).toEqual([
		['Découvrir', []]
	]);

	expect(await make(call, 'fr', options)).toMatchObject({ already: false, problems: [] });
	expect((await spaces(call)).map((space) => space.tables.length)).toEqual([ALL.length]);
});

test('what the person reads from elsewhere stays, by a link or by choices', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await make(call, 'fr', options);
	await call('create_base', { name: 'TEST own' });
	const name = { name: 'Name', type: 'text' };
	await call('create_table', {
		base: 'TEST own',
		name: 'TEST link',
		fields: [name, { name: 'TEST who', type: 'link', target: 'Artisans' }]
	});
	// Choices come from a table of the same space, so this one is made there and taken out.
	await call('create_table', { base: 'Découvrir', name: 'TEST pick', fields: [name] });
	await call('create_view', {
		base: 'Découvrir',
		table: 'TEST pick',
		name: 'TEST entry',
		type: 'entry',
		config: { source: { field: 'Name', table: 'Plantes', name: 'Nom' } }
	});
	await call('move', { base: 'Découvrir', table: 'TEST pick', to: 'TEST own' });
	const theirs = await contents(call, 'TEST own');

	const { removed, kept } = await remove(call, options);
	expect(kept).toEqual(expect.arrayContaining(['Artisans', 'Plantes']));
	expect(removed).toEqual(expect.arrayContaining(['Électricité', 'Jours fériés']));
	expect(await contents(call, 'TEST own')).toEqual(theirs);
});

test('an instruction to the assistant rewritten is a change', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await make(call, 'fr', options);
	await call('update_field', {
		base: 'Découvrir',
		table: 'Plantes',
		field: 'Conseil',
		fill: { prompt: 'TEST one line about {Nom}', new_rows: false }
	});

	expect((await remove(call, options)).kept).toContain('Plantes');
});

test('a space the person renamed stays', async ({ context, account, baseURL }, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	await make(call, 'fr', options);
	const space = await named(call, 'Découvrir');
	await call('rename', { base: space.id, id: space.id, name: 'TEST maison' });

	expect(await remove(call, options)).toMatchObject({ removed: ALL, kept: [] });
	expect((await named(call, 'TEST maison')).tables).toEqual([]);
});

test('a removal cut half way is finished by running it again', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	const before = await spaces(call);
	await make(call, 'fr', options);
	const space = await named(call, 'Découvrir');
	await call('delete', { base: space.id, id: space.tables.at(-1)!.id });
	await expect(make(call, 'fr', options)).rejects.toThrow(/missing.*--remove/u);

	await expect(remove(cutAfter(call, 3), options)).rejects.toThrow('TEST the network cut');
	await expect(make(call, 'fr', options)).rejects.toThrow(/--remove/u);
	// Written to between the two runs: the person's by now.
	await call('add_rows', {
		base: 'Découvrir',
		table: 'Électricité',
		rows: [{ Date: '2026-01-01' }]
	});

	const { removed, kept } = await remove(call, options);
	expect(kept).toEqual(['Électricité']);
	expect(removed).toEqual(['Travaux', 'Tâches', 'Ménage', 'Plantes']);
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(kept);

	await call('delete', { id: space.id });
	expect(await spaces(call)).toEqual(before);
});

/** A run killed at its `at`th call to `tool`: nothing after it reaches the server, its own tidying neither. */
function killedAt(call: Client, tool: string, at = 1): Client {
	let seen = 0;
	const cut: Call = async (name, args) => {
		if (name === tool) seen += 1;
		if (seen >= at) throw new Error('TEST killed');
		return call(name, args);
	};
	return Object.assign(cut, { filled: call.filled });
}

test('what a killed run left half made is cleaned by a removal', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	const before = await spaces(call);
	await expect(make(killedAt(call, 'update_field'), 'fr', options)).rejects.toThrow('TEST killed');
	await expect(make(call, 'fr', options)).rejects.toThrow(/half made.*--remove/u);
	// A row of the person's: the table holding it stays.
	await call('add_rows', { base: 'Découvrir', table: 'Plantes', rows: [{ Nom: 'TEST fern' }] });

	const { removed, kept } = await remove(call, options);
	// With it stays all that it reads, through the rooms it links to.
	expect(kept).toEqual(expect.arrayContaining(['Pièces', 'Plantes']));
	expect(removed).toEqual(expect.arrayContaining(['Tâches', 'Ménage', 'Électricité']));
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(kept);

	await call('delete', { id: (await named(call, 'Découvrir')).id });
	expect(await spaces(call)).toEqual(before);
});

test('a rerun retries the part a service failed', async ({ context, account, baseURL }, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	const down: Call = async (name, args) => {
		if (name === 'connect_source') throw new Error('TEST the service is down');
		return call(name, args);
	};
	const failed = await make(Object.assign(down, { filled: call.filled }), 'fr', options);
	expect(failed.problems).toEqual(['Error: TEST the service is down']);

	expect(await make(call, 'fr', options)).toMatchObject({ already: false, problems: [] });
	expect((await named(call, 'Découvrir')).tables.map((table) => table.name)).toEqual(ALL);
	expect(await make(call, 'fr', options)).toMatchObject({ already: true });
	expect((await remove(call, options)).removed).toEqual(ALL);
});

test('a half made space whose tables all stay is not asked to be removed for ever', async ({
	context,
	account,
	baseURL
}, info) => {
	const { call, options } = await setUp(context, account, baseURL!, info.outputPath('made.json'));
	await call('create_base', { name: 'TEST own' });
	await expect(make(killedAt(call, 'create_table', 2), 'fr', options)).rejects.toThrow('killed');
	await call('add_rows', { base: 'Découvrir', table: 'Pièces', rows: [{ Nom: 'TEST cellar' }] });

	expect(await remove(call, options)).toMatchObject({ removed: [], kept: ['Pièces'] });
	await expect(make(call, 'fr', options)).rejects.toThrow(/delete the tables it left/u);
});
