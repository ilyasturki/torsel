import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as item } from '../../../routes/api/lookup/item/+server.ts';
import { GET as search } from '../../../routes/api/lookup/+server.ts';
import { inLocale } from '../http/locale.ts';
import { guardedFetch } from '../net/guard.ts';
import { details, resetLookups, suggest } from './index.ts';
import { answers, recorded } from './recorded.ts';

vi.mock('$app/env', () => ({ building: false }));
vi.mock('../net/guard.ts', () => ({ guardedFetch: vi.fn() }));

const fetched = vi.mocked(guardedFetch);
const urls = (): URL[] => fetched.mock.calls.map(([url]) => url as URL);

beforeEach(() => {
	resetLookups();
	fetched.mockReset().mockImplementation(recorded);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('places', () => {
	it('suggests venues around a point, then reads the picked one', async () => {
		const { items, attribution } = await suggest('places', 'Le Procop', { near: '48.853,2.338' });

		expect(items[0]).toEqual({
			id: 'N2386622236',
			title: 'Le Procope',
			subtitle: "Rue de l'Ancienne Comédie, Paris, France",
			near: '48.85306,2.33875'
		});
		expect(attribution).toEqual(['© OpenStreetMap contributors']);
		expect(urls()[0].searchParams.getAll('osm_tag')).toEqual([
			'amenity',
			'tourism',
			'shop',
			'leisure'
		]);
		expect(urls()[0].searchParams.get('lat')).toBe('48.853');

		const held = await details('places', ['N2386622236']);
		expect(held.get('N2386622236')).toEqual({
			title: 'Le Procope',
			values: {
				address: "Rue de l'Ancienne Comédie",
				city: 'Paris',
				cuisine: 'French',
				website: 'https://www.procope.com'
			}
		});
		expect(urls()[1].host).toBe('nominatim.openstreetmap.org');
	});

	it('lists a place once when the provider repeats it', async () => {
		const feature = {
			properties: { osm_type: 'N', osm_id: 1, name: 'Hotel' },
			geometry: { coordinates: [2, 48] }
		};
		fetched.mockImplementation(answers({ features: [feature, feature] }));

		expect((await suggest('places', 'Hotel')).items.map((one) => one.id)).toEqual(['N1']);
	});

	it('names the cuisine in the language of the person', async () => {
		const held = await inLocale('fr', () => details('places', ['N2386622236']));

		expect(held.get('N2386622236')?.values.cuisine).toBe('Française');
		expect(urls()[0].searchParams.get('accept-language')).toBe('fr');
	});

	it('tells the provider the software and its repository, nothing else', async () => {
		await suggest('places', 'Le Procop');

		expect(fetched.mock.calls[0][1].headers).toEqual({
			'user-agent': 'Torsel (+https://github.com/ilyasturki/torsel)'
		});
	});

	it('refuses an id of another shape before any call', async () => {
		expect(await details('places', ['1&x=2', '../etc'])).toEqual(new Map());
		expect(fetched).not.toHaveBeenCalled();
	});
});

describe('foods', () => {
	it('keeps the generic food when the product read fails', async () => {
		fetched.mockImplementation(answers({}, 500));

		const held = await details('foods', ['o3017620422003', 'c13005']);
		expect([...held.keys()]).toEqual(['c13005']);
	});

	it('puts the generic food before the packaged ones, per 100 g', async () => {
		const { items, attribution } = await inLocale('fr', () => suggest('foods', 'banane'));

		expect(items[0]).toMatchObject({
			title: 'Banane, chair sans peau, crue',
			subtitle: '87,6 kcal / 100 g · Ciqual'
		});
		expect(items.at(-1)?.id).toMatch(/^o\d+$/u);
		expect(attribution).toEqual(['Anses, table Ciqual 2025 (CC BY 4.0)', 'Open Food Facts (ODbL)']);
	});

	it('keeps what a packaged product holds from the search', async () => {
		const { items } = await suggest('foods', 'skyr');
		const held = await details('foods', [items[0].id]);

		expect(held.get(items[0].id)).toEqual({
			title: 'SKYR',
			values: {
				kcal: '62',
				protein: '11',
				serving: '100',
				brand: 'DELHAIZE',
				barcode: '5400119538442'
			}
		});
		expect(fetched).toHaveBeenCalledTimes(1);
	});

	it('tries the word as a beginning when nothing matches it whole', async () => {
		fetched.mockImplementationOnce(answers({ hits: [] }));
		const { items } = await suggest('foods', 'skyr dano');

		expect(items.length).toBeGreaterThan(0);
		expect(urls().map((url) => url.searchParams.get('q'))).toEqual(['skyr dano', 'skyr dano*']);
	});

	it('reads a barcode from the product itself', async () => {
		const { items } = await suggest('foods', '3017620422003');

		expect(items).toEqual([
			{
				id: 'o3017620422003',
				title: 'Nutella',
				subtitle: 'Ferrero · 539 kcal / 100 g · Open Food Facts'
			}
		]);
		expect(urls()[0].pathname).toBe('/api/v2/product/3017620422003.json');
	});

	it('reads no product from a code still being typed', async () => {
		for (const typed of ['30176204', '301762042', '3017620422', '301762042200']) {
			expect((await suggest('foods', typed)).items).toEqual([]);
		}
		expect(fetched).not.toHaveBeenCalled();
	});

	it('still has the generic foods when Open Food Facts fails, and asks again', async () => {
		fetched.mockRejectedValue(new Error('timeout'));

		expect((await suggest('foods', 'banana')).items.length).toBeGreaterThan(0);
		await suggest('foods', 'banana');
		expect(fetched).toHaveBeenCalledTimes(2);
	});
});

describe('books and films', () => {
	it('reads a book from Open Library', async () => {
		const { items } = await suggest('books', 'notre-dame de paris');
		const held = await details('books', [items[0].id]);

		expect(held.get(items[0].id)?.values).toEqual({
			author: 'Victor Hugo',
			year: '1831',
			pages: '442'
		});
	});

	it('reads a film from Wikidata, its genres named alone', async () => {
		const { items } = await suggest('films', 'metropoli');
		expect(items[0]).toMatchObject({ id: 'Q151599', title: 'Metropolis' });

		const held = await details('films', ['Q151599']);
		expect(held.get('Q151599')?.values).toEqual({
			year: '1927',
			director: 'Fritz Lang',
			genres: 'Silent; Drama; Science fiction; Dystopian',
			minutes: '153'
		});
	});

	it('takes the name Wikidata keeps once for every language', async () => {
		const names = { Q151599: { labels: { mul: { value: 'Metropolis' } } } };
		fetched.mockImplementation((url, options) =>
			(url as URL).searchParams.get('action') === 'wbgetentities'
				? answers({ entities: names })(url, options)
				: recorded(url, options)
		);

		expect((await suggest('films', 'metropoli')).items.map((one) => one.title)).toEqual([
			'Metropolis'
		]);
	});
});

describe('limits', () => {
	it('gives an empty list, not an error, when a provider fails', async () => {
		fetched.mockRejectedValue(new Error('timeout'));
		for (const provider of ['places', 'books', 'films'] as const) {
			expect(await suggest(provider, 'anything')).toEqual({ items: [], attribution: [] });
		}
		fetched.mockImplementation(answers({ error: 'down' }, 503));
		expect((await suggest('places', 'something else')).items).toEqual([]);
	});

	it('asks a provider once for the same words', async () => {
		await suggest('books', 'notre-dame de paris');
		await suggest('books', '  Notre-Dame  de Paris ');

		expect(fetched).toHaveBeenCalledTimes(1);
	});

	it('asks nothing for a single letter', async () => {
		expect((await suggest('places', 'a')).items).toEqual([]);
		expect(fetched).not.toHaveBeenCalled();
	});
});

describe('routes', () => {
	const event = (query: string, id: string | null = 'u_1') =>
		({
			locals: { credential: id === null ? null : { user: { id } } },
			url: new URL(`https://torsel.test/api/lookup?${query}`)
		}) as never;

	it('answers suggestions and one item', async () => {
		const list = await search(event('provider=books&q=notre-dame+de+paris'));
		expect(await list.json()).toMatchObject({ attribution: ['Open Library'] });

		const one = await item(event('provider=books&id=OL15202030W'));
		expect(await one.json()).toMatchObject({
			item: { title: 'Notre Dame de Paris' },
			attribution: ['Open Library']
		});
	});

	it.each([['provider=google&q=ab'], ['provider=places&q=ab&near=https://elsewhere'], ['q=ab']])(
		'refuses %s',
		async (query) => {
			await expect(search(event(query))).rejects.toMatchObject({ status: 400 });
		}
	);

	it('refuses an id that is not the provider’s', async () => {
		await expect(item(event('provider=films&id=Q1|Q2'))).rejects.toMatchObject({ status: 400 });
	});

	it('needs a signed-in person', async () => {
		await expect(search(event('provider=books&q=ab', null))).rejects.toMatchObject({
			status: 401
		});
	});

	it('stops an account at sixty calls a minute', async () => {
		for (let call = 0; call < 60; call += 1) await search(event('provider=books&q=a'));

		await expect(search(event('provider=books&q=a'))).rejects.toMatchObject({ status: 429 });
		expect((await search(event('provider=books&q=a', 'u_2'))).status).toBe(200);
	});
});
