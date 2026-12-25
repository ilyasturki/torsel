import { describe, expect, it } from 'vitest';

import { addField, createBase, createTable, insertRows, updateRecord } from './actions.ts';
import { Hlc } from './clock.ts';
import { addressTargets } from './implied.ts';
import { NO_LOOKUP, mapsUrl } from './lookup.ts';
import type { LookupSpec } from './lookup.ts';
import type { Change, Value } from './model.ts';
import { shownField } from './shown.ts';
import { Workspace } from './workspace.ts';

function table(names: string[]) {
	const ws = new Workspace();
	const clock = new Hlc('test');
	const apply = (changes: Change[]) => {
		for (const change of changes) ws.stamp(change, clock.tick());
	};
	const base = createBase(ws, 'Home');
	apply(base.changes);
	const made = createTable(
		ws,
		base.id,
		'Trips',
		names.map((name) => ({ name, type: 'text' as const })),
		() => []
	);
	apply(made.changes);
	const field = (name: string) => ws.fields(made.id).find((one) => one.name === name)!;
	const lookup = (name: string): LookupSpec | null => field(name).lookup;
	const fill = (name: string, values: string[]) =>
		apply(
			insertRows(
				ws,
				made.id,
				values.map((value) => ({ [field(name).id]: value }))
			).changes
		);
	return { ws, apply, base: base.id, id: made.id, field, lookup, fill };
}

describe('a text field used as an address', () => {
	it.each(['Adresse', 'address', 'Adresse du gîte', 'Rue', 'Street'])('by its name: %s', (name) => {
		expect(table([name]).lookup(name)?.provider).toBe('address');
	});

	it.each(['Adresse e-mail', 'Email address', 'IP address', 'Web address', 'Name', 'Streetwear'])(
		'is not one: %s',
		(name) => {
			expect(table([name]).lookup(name)).toBeNull();
		}
	);

	it('by what it holds, once most cells read as streets', () => {
		const t = table(['Where']);
		t.fill('Where', ['12 rue des Lilas', '4 bis avenue Foch']);
		expect(t.lookup('Where')).toBeNull();

		t.fill('Where', ['221 Baker Street', 'at home']);
		expect(t.lookup('Where')?.provider).toBe('address');

		t.fill('Where', ['Lyon', 'Nice', 'Metz']);
		expect(t.lookup('Where')).toBeNull();
	});

	it('fills the town and postcode fields beside it', () => {
		const t = table(['Adresse', 'Ville', 'Code postal']);
		expect(t.lookup('Adresse')?.map).toEqual({
			city: t.field('Ville').id,
			postcode: t.field('Code postal').id
		});
	});

	it('with two addresses, fills only the town named after each', () => {
		const shared = table(['Adresse départ', 'Adresse arrivée', 'Ville']);
		expect(shared.lookup('Adresse départ')?.map).toEqual({});
		expect(shared.lookup('Adresse arrivée')?.map).toEqual({});

		const paired = table(['Adresse départ', 'Ville départ', 'Adresse arrivée', 'Ville']);
		expect(paired.lookup('Adresse départ')?.map).toEqual({ city: paired.field('Ville départ').id });
		expect(paired.lookup('Adresse arrivée')?.map).toEqual({});

		const main = table(['Adresse', 'Ville', 'Code postal', 'Adresse du bureau']);
		expect(main.lookup('Adresse')?.map).toEqual({
			city: main.field('Ville').id,
			postcode: main.field('Code postal').id
		});
		expect(main.lookup('Adresse du bureau')?.map).toEqual({});
	});

	it.each([
		[['Départ', 'Ville de départ', 'Arrivée', 'Ville d’arrivée'], 'Ville d’arrivée'],
		[['Départ', 'Ville de départ', 'Arrivée'], undefined],
		[['Ville de départ', 'Adresse de départ', 'Arrivée', 'Ville'], undefined],
		[['Domicile', 'Ville', 'Ville domicile'], 'Ville domicile']
	])('turned on by hand among %j, takes its own town', (names, town) => {
		const t = table(names);
		const mine = names.find((name) => ['Arrivée', 'Domicile'].includes(name))!;
		const map = addressTargets(t.ws, t.ws.get(t.field(mine).id)!);
		expect(map.city).toBe(town === undefined ? undefined : t.field(town).id);
	});

	it('suggests near where the account looks for places', () => {
		const t = table(['Restaurant', 'Where']);
		t.apply(
			updateRecord(t.ws, t.field('Restaurant').id, {
				lookup: {
					provider: 'places',
					near: '48.877,2.337',
					nearName: '75009',
					map: { address: t.field('Where').id }
				}
			})
		);
		expect(t.lookup('Where')).toMatchObject({
			provider: 'address',
			near: '48.877,2.337',
			nearName: '75009'
		});

		const other = createTable(
			t.ws,
			t.base,
			'Friends',
			[{ name: 'Adresse', type: 'text' }],
			() => []
		);
		t.apply(other.changes);
		expect(t.ws.fields(other.id)[0].lookup?.near).toBe('48.877,2.337');
	});

	it('stays off once turned off, for the guests of the table too', () => {
		const t = table(['Adresse']);
		const id = t.field('Adresse').id;
		t.apply(updateRecord(t.ws, id, { lookup: NO_LOOKUP }));
		expect(t.lookup('Adresse')).toBeNull();
		expect(shownField(t.ws.get(id)!.data, 'editor').lookup).toEqual(NO_LOOKUP);
	});

	it('leaves a field its own setting, and comes back when that is undone', () => {
		const t = table(['Adresse']);
		const id = t.field('Adresse').id;
		const set = updateRecord(t.ws, id, { lookup: { provider: 'books', near: null, map: {} } });
		const stamped = set.map((change) => t.ws.stamp(change, new Hlc('other').tick()));
		expect(t.lookup('Adresse')?.provider).toBe('books');

		t.apply(stamped.map((one) => one.inverse));
		expect(t.lookup('Adresse')?.provider).toBe('address');
		expect(t.ws.get(id)!.data.lookup satisfies Value).toBeNull();
	});

	it('needs a text field', () => {
		const t = table([]);
		const made = addField(t.ws, t.id, { name: 'Adresse', type: 'url' });
		t.apply(made.changes);
		expect(t.lookup('Adresse')).toBeNull();
	});
});

describe('a row on Google Maps', () => {
	it('searches the name of the place with its address', () => {
		const t = table(['Name', 'Adresse']);
		t.apply(
			insertRows(t.ws, t.id, [
				{ [t.field('Name').id]: 'Poke & Co', [t.field('Adresse').id]: '4 rue Neuve' },
				{ [t.field('Name').id]: 'Nowhere' }
			]).changes
		);
		const [there, nowhere] = t.ws.rows(t.id);

		expect(new URL(mapsUrl(t.ws, there.id)!).searchParams.get('query')).toBe(
			'Poke & Co 4 rue Neuve'
		);
		expect(mapsUrl(t.ws, nowhere.id)).toBeNull();
	});
});
