import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Hlc } from '../../core/clock.ts';
import { diffOf } from '../../core/diff.ts';
import type { Connector } from '../../core/connector.ts';
import { Workspace } from '../../core/workspace.ts';
import type { ConnectorRow } from '../db/schema.ts';
import { resetLookups } from '../lookup/index.ts';
import { recorded } from '../lookup/recorded.ts';
import { guardedFetch } from '../net/guard.ts';
import type { ToolContext } from './toolkit.ts';
import { runTool, toolNamed } from './toolkit.ts';

vi.mock('$app/env', () => ({ building: false }));
vi.mock('../net/guard.ts', async (actual) => ({
	...(await actual<typeof import('../net/guard.ts')>()),
	guardedFetch: vi.fn()
}));

beforeEach(() => {
	resetLookups();
	vi.mocked(guardedFetch).mockReset().mockImplementation(recorded);
});

async function restaurants() {
	const ws = new Workspace();
	const hlc = new Hlc('ai');
	const ctx: ToolContext = {
		ws,
		actor: { user: 'u_test', path: 'assistant' },
		reach: () => () => true,
		commit(action) {
			for (const change of action.changes) ws.stamp(change, hlc.tick());
		}
	};
	const call = async (name: string, input: object): Promise<unknown> => {
		const tool = toolNamed(name);
		if (tool === undefined) throw new Error(name);
		const outcome = await runTool(ctx, tool, input);
		return outcome.ok ? outcome.result : { error: outcome.error };
	};
	const at = { base: 'City', table: 'Restaurants' };
	await call('create_base', { name: 'City' });
	await call('create_table', {
		base: 'City',
		name: 'Restaurants',
		fields: [
			{ name: 'Nom', type: 'text' },
			{ name: 'Adresse', type: 'text' },
			{ name: 'Cuisine', type: 'choice', choices: ['French'] },
			{ name: 'Note', type: 'rating' }
		]
	});
	const lookups = () =>
		ws
			.fields(ws.tables(ws.bases()[0].id)[0].id)
			.map((field) => [field.name, field.lookup] as const);
	return { ws, ctx, call, at, lookups };
}

const SETTING = {
	provider: 'places',
	near: '48.853, 2.338',
	nearName: '1 rue du Four',
	fields: { address: 'Adresse', cuisine: 'Cuisine' }
};

describe('the lookup setting', () => {
	it('is set on a text field and read back with its fields named', async () => {
		const { ws, call, at, lookups } = await restaurants();
		await call('update_field', { ...at, field: 'Nom', lookup: SETTING });

		const table = ws.tables(ws.bases()[0].id)[0];
		const id = (name: string) => ws.fields(table.id).find((field) => field.name === name)?.id;
		expect(Object.fromEntries(lookups()).Nom).toEqual({
			provider: 'places',
			near: '48.853,2.338',
			nearName: '1 rue du Four',
			map: { address: id('Adresse'), cuisine: id('Cuisine') }
		});

		await call('rename', { base: 'City', table: 'Restaurants', name: 'Tables' });
		const described = await call('describe_base', { base: 'City' });
		expect(JSON.stringify(described)).toContain(
			'"lookup":{"provider":"places","near":"48.853,2.338","nearName":"1 rue du Four","fields":{"address":"Adresse","cuisine":"Cuisine"}}'
		);
	});

	it('comes with a new field and goes with null', async () => {
		const { call, at, lookups } = await restaurants();
		await call('add_field', { ...at, name: 'Livre', type: 'text', lookup: { provider: 'books' } });
		expect(Object.fromEntries(lookups()).Livre).toEqual({ provider: 'books', near: null, map: {} });

		await call('update_field', { ...at, field: 'Livre', lookup: null });
		expect(Object.fromEntries(lookups()).Livre).toBeNull();
	});

	it('stays off on a new field named as an address, given null', async () => {
		const { call, at, lookups } = await restaurants();
		await call('add_field', { ...at, name: 'Rue', type: 'text', lookup: null });

		expect(Object.fromEntries(lookups()).Rue).toBeNull();
	});

	it('is read back when a connected service answers it', async () => {
		const { ws, call, at } = await restaurants();
		ws.stamp(
			{
				...ws.fields(ws.tables(ws.bases()[0].id)[0].id)[0],
				kind: 'field',
				base: ws.bases()[0].id,
				parent: ws.tables(ws.bases()[0].id)[0].id,
				set: { lookup: { provider: 'c_drinks000000', near: null, map: {} } }
			},
			new Hlc('other').tick()
		);
		const described = await call('describe_base', { base: at.base });

		expect(toolNamed('describe_base')?.output.safeParse(described).error).toBeUndefined();
		expect(JSON.stringify(described)).toContain('"provider":"c_drinks000000"');
	});

	it('takes a connected service’s date and keeps a number it cannot read as said', async () => {
		const { ctx, call, at, lookups } = await restaurants();
		const id = 'c_drinks000000';
		const row = {
			id,
			userId: 'u_test',
			version: 1,
			name: 'Drinks',
			url: 'https://api.example.com/?q={{query}}',
			items: 'results',
			title: 'name',
			subtitle: null,
			values: [
				{ name: 'opened', path: 'opened', type: 'date' },
				{ name: 'length', path: 'length', type: 'number' }
			],
			auth: 'none',
			authName: null,
			secret: null
		} as unknown as ConnectorRow;
		ctx.connectors = {
			list: () => [{ ...row, host: 'api.example.com' } as unknown as Connector],
			approved: () => row,
			propose: () => Promise.reject(new Error('unused'))
		};
		vi.mocked(guardedFetch).mockResolvedValue({
			url: 'https://api.example.com/',
			status: 200,
			headers: { 'content-type': 'application/json' },
			body: Buffer.from(
				JSON.stringify({ results: [{ name: 'Morgon', opened: '2024-03-05', length: '142 min' }] })
			)
		});

		await call('add_field', { ...at, name: 'Ouvert', type: 'date' });
		await call('update_field', {
			...at,
			field: 'Nom',
			lookup: { provider: id, fields: { opened: 'Ouvert' } }
		});
		expect(Object.fromEntries(lookups()).Nom?.map.opened).toBeDefined();

		const found = await call('lookup', { provider: id, query: 'morgon' });
		expect(toolNamed('lookup')?.output.safeParse(found).error).toBeUndefined();
		expect(found).toMatchObject({
			items: [{ values: { opened: '2024-03-05', length: '142 min' } }]
		});
	});

	it('survives a duplicated table, pointing at the copied fields', async () => {
		const { ws, call, at } = await restaurants();
		await call('update_field', { ...at, field: 'Nom', lookup: SETTING });
		await call('duplicate', { ...at });

		const copy = ws.tables(ws.bases()[0].id)[1];
		const [name, address] = ws.fields(copy.id);
		expect(name.lookup?.map.address).toBe(address.id);
	});

	it('shows a moved point on the change card, naming a field deleted since', async () => {
		const { ws, call, at } = await restaurants();
		await call('update_field', { ...at, field: 'Nom', lookup: SETTING });
		const table = ws.tables(ws.bases()[0].id)[0];
		const [name, address, cuisine] = ws.fields(table.id);
		await call('delete', { base: 'City', id: address.id });
		expect(ws.field(address.id)).toBeUndefined();

		const spec = (near: string, nearName?: string) => ({
			provider: 'places',
			near,
			...(nearName === undefined ? {} : { nearName }),
			map: { address: address.id, cuisine: cuisine.id }
		});
		const change = { id: name.id, kind: 'field' as const, base: table.base, parent: table.id };
		const diff = diffOf(ws, {
			id: 'a',
			turn: 1,
			status: 'applied',
			summary: '',
			changes: [{ ...change, set: { lookup: spec('45.764,4.835') } }],
			before: [{ ...change, set: { lookup: spec('48.853,2.338', '1 rue du Four') } }]
		});
		const card = JSON.stringify(diff);
		expect(card).toContain('"near":"1 rue du Four","fields":["Adresse","Cuisine"]');
		expect(card).toContain('"near":"","fields":["Adresse","Cuisine"]');
	});

	it.each([
		['Note', SETTING, 'only a text field can suggest'],
		['Nom', { provider: 'places', fields: { kcal: 'Note' } }, 'places has no "kcal"'],
		['Nom', { provider: 'places', fields: { address: 'Nom' } }, 'already takes the name'],
		['Nom', { provider: 'places', fields: { address: 'Note' } }, 'address needs a text field'],
		['Nom', { provider: 'places', near: 'Paris' }, 'near is "latitude,longitude"'],
		['Nom', { provider: 'films', near: '48,2' }, 'only places and address take near']
	])('refuses it on %s: %o', async (field, lookup, message) => {
		const { call, at } = await restaurants();

		const answer = await call('update_field', { ...at, field, lookup });
		expect((answer as { error: string }).error).toContain(message);
	});
});

describe('the lookup tool', () => {
	it('finds a place by name with what to write', async () => {
		const { call } = await restaurants();

		const answer = await call('lookup', { provider: 'places', query: 'Le Procop' });
		expect(answer).toMatchObject({ attribution: ['© les contributeurs d’OpenStreetMap'] });
		expect((answer as { items: object[] }).items[0]).toEqual({
			name: 'Le Procope',
			about: "Rue de l'Ancienne Comédie, Paris, France",
			values: {
				address: "Rue de l'Ancienne Comédie",
				city: 'Paris',
				cuisine: 'Française',
				website: 'https://www.procope.com'
			}
		});
	});

	it('answers a request without a language in the table’s own, which table names', async () => {
		const { call, at } = await restaurants();

		const answer = await call('lookup', { provider: 'foods', query: 'banane', ...at });

		expect((answer as { items: { name: string }[] }).items[0].name).toBe(
			'Banane, chair sans peau, crue'
		);
	});

	it('gives numbers as numbers and genres as a list', async () => {
		const { call } = await restaurants();

		const answer = await call('lookup', { provider: 'films', query: 'metropoli' });
		expect((answer as { items: { values: object }[] }).items[0].values).toEqual({
			year: 1927,
			director: 'Fritz Lang',
			genres: ['Muet', 'Drame', 'Science-fiction', 'Dystopique'],
			minutes: 153
		});
	});
});
