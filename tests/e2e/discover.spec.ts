import { randomUUID } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';

import { mcp } from '../../scripts/discover/client.ts';
import type { Call } from '../../scripts/discover/client.ts';
import { make, remove } from '../../scripts/discover/make.ts';

import { expect, signIn, test } from './harness.ts';

const LINKS = process.env.TORSEL_TEST_SOURCES ?? '';

type Listed = {
	name: string;
	tables: { name: string; rows: number; views: { name: string; type: string }[] }[];
};

async function token(request: APIRequestContext, base: string): Promise<Call> {
	const response = await request.post('/api/auth/tokens', {
		data: { label: 'Discover', access: 'write', expiresInDays: 1 }
	});
	expect(response.status(), await response.text()).toBe(201);
	return mcp(base, ((await response.json()) as { token: string }).token);
}

const spaces = async (call: Call) => (await call('list_bases', {})).bases as Listed[];

test('the showcase space is made once by a token, and removed without touching the rest', async ({
	context,
	account,
	baseURL
}, info) => {
	test.skip(info.project.name !== 'desktop', 'no screen in it');
	test.slow();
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
	const outside = { holidays: `${LINKS}/${key}/holidays`, species: false };
	const call = await token(context.request, baseURL!);
	await call('create_base', { name: 'TEST own' });
	await call('create_table', {
		base: 'TEST own',
		name: 'TEST mine',
		fields: [{ name: 'Name', type: 'text' }]
	});
	const own = (await spaces(call))[0]!;

	const real = globalThis.fetch;
	globalThis.fetch = (url, init) =>
		init?.method === 'PUT' ? Promise.resolve(new Response('', { status: 500 })) : real(url, init);
	await expect(make(call, 'fr', outside)).rejects.toThrow(/picture/u);
	globalThis.fetch = real;
	expect(await make(call, 'fr', outside)).toMatchObject({ already: false, problems: [] });
	const bare = await call('query', {
		base: 'Découvrir',
		sql: 'select count(*) from "Pièces" where "Photo" is null'
	});
	expect(bare.rows).toEqual([[0]]);
	const made = await spaces(call);
	const space = made.find((one) => one.name === 'Découvrir')!;
	expect(space.tables.map((table) => [table.name, table.rows > 0])).toEqual(
		[
			'Pièces',
			'Budget maison',
			'Artisans',
			'Travaux',
			'Tâches',
			'Ménage',
			'Plantes',
			'Électricité',
			'Jours fériés'
		].map((name) => [name, true])
	);

	const again = await token(context.request, baseURL!);
	expect(await make(again, 'fr', outside)).toMatchObject({ already: true });
	expect(await spaces(again)).toEqual(made);

	await again('create_table', {
		base: 'Découvrir',
		name: 'TEST kept',
		fields: [{ name: 'Name', type: 'text' }]
	});
	expect((await remove(again)).kept).toEqual(['TEST kept']);
	const left = await spaces(again);
	expect(left[0]).toEqual(own);
	expect(left[1]!.tables.map((table) => table.name)).toEqual(['TEST kept']);

	await again('delete', {
		base: 'Découvrir',
		id: (left[1] as Listed & { tables: { id: string }[] }).tables[0]!.id
	});
	await remove(again);
	expect(await spaces(again)).toEqual([own]);
});
