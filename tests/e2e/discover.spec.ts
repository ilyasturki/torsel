import { randomUUID } from 'node:crypto';

import type { APIRequestContext, BrowserContext } from '@playwright/test';

import { mcp } from '../../scripts/discover/client.ts';
import type { Call } from '../../scripts/discover/client.ts';
import { make, remove } from '../../scripts/discover/make.ts';

import type { Account } from './harness.ts';
import { expect, signIn, test } from './harness.ts';

const LINKS = process.env.TORSEL_TEST_SOURCES ?? '';

type Table = { id: string; name: string; rows: number };
type Listed = { id: string; name: string; tables: Table[] };

async function token(request: APIRequestContext, base: string): Promise<Call> {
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
	const options = { holidays: `${LINKS}/${key}/holidays`, species: false, record };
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
