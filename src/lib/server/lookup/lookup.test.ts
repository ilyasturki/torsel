import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as item } from '../../../routes/api/lookup/item/+server.ts';
import { GET as search } from '../../../routes/api/lookup/+server.ts';
import { createBase, createTable } from '../../core/actions.ts';
import { Hlc } from '../../core/clock.ts';
import { tableLanguage } from '../../core/lookup.ts';
import type { Change } from '../../core/model.ts';
import { Workspace } from '../../core/workspace.ts';
import { inLocale } from '../http/locale.ts';
import { guardedFetch } from '../net/guard.ts';
import { details, resetLookups, suggest } from './index.ts';
import { answers, recorded } from './recorded.ts';

vi.mock('$app/env', () => ({ building: false }));
vi.mock('../net/guard.ts', () => ({ guardedFetch: vi.fn() }));

const fetched = vi.mocked(guardedFetch);
const urls = (): URL[] => fetched.mock.calls.map(([url]) => url as URL);

beforeEach(() => {
	vi.useRealTimers();
	resetLookups();
	fetched.mockReset().mockImplementation(recorded);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('addresses', () => {
	const hosts = (): string[] => urls().map((url) => url.host);

	it('gives the streets of the French base around the point, and picking one costs no call', async () => {
		const { items, attribution } = await suggest('address', '33 ru', { near: '48.877,2.337' });

		expect(items[0]).toEqual({
			id: '75109_1920_00033',
			title: '33 Rue de Châteaudun',
			subtitle: '75009 Paris'
		});
		expect(attribution).toEqual(['Base Adresse Nationale']);
		expect(urls()[0].searchParams.get('lat')).toBe('48.877');
		const searching = fetched.mock.calls.length;
		const held = await details('address', ['75109_1920_00033']);
		expect(held.get('75109_1920_00033')?.values).toEqual({
			postcode: '75009',
			city: 'Paris',
			full: '33 Rue de Châteaudun, 75009 Paris'
		});
		expect(fetched.mock.calls).toHaveLength(searching);
	});

	it('asks OpenStreetMap when the French base only has a poor match', async () => {
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'data.geopf.fr'
				? answers({
						features: [{ properties: { id: '1_2', name: 'Rue Downing', score: 0.3 } }]
					})(url, options)
				: recorded(url, options)
		);

		const { items, attribution } = await suggest('address', '10 downing street');

		expect(items[0]).toMatchObject({
			title: '10 Downing Street',
			subtitle: expect.stringContaining('London')
		});
		// The rest of the answer is buildings merely called that.
		expect(items.map((one) => one.title)).toEqual(['10 Downing Street']);
		expect(attribution).toEqual(['© OpenStreetMap contributors']);
		expect(hosts()).toEqual(['data.geopf.fr', 'photon.komoot.io']);
	});

	it('asks OpenStreetMap first around a point outside France', async () => {
		await suggest('address', '10 downing', { near: '51.5,-0.12' });

		expect(hosts()).toEqual(['photon.komoot.io']);
		expect(urls()[0].searchParams.getAll('layer')).toEqual(['house', 'street']);
	});

	it('puts the city’s own street before the French ones around a point just outside France', async () => {
		const street = (id: number, city: string, at: number[], extra: object) => ({
			geometry: { coordinates: at },
			properties: { name: 'Rue Neuve', city, postcode: String(id), ...extra }
		});
		fetched.mockImplementation(async (url, options) =>
			answers({
				features: [
					(url as URL).host === 'data.geopf.fr'
						? street(59163, 'Condé-sur-l’Escaut', [3.59, 50.45], { id: '59153_0001', score: 0.9 })
						: street(1000, 'Bruxelles', [4.355, 50.851], {
								osm_type: 'W',
								osm_id: 7,
								type: 'street',
								countrycode: 'BE',
								country: 'Belgique'
							})
				]
			})(url, options)
		);

		const { items } = await suggest('address', 'rue neuve', { near: '50.847,4.352' });

		expect(items[0].subtitle).toBe('1000 Bruxelles, Belgique');
	});

	it('still answers when the French base is down, and asks it again next time', async () => {
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'data.geopf.fr'
				? answers({}, 503)(url, options)
				: recorded(url, options)
		);

		expect((await suggest('address', '10 downing')).items).not.toEqual([]);
		await suggest('address', '10 downing');

		expect(hosts().filter((host) => host === 'data.geopf.fr')).toHaveLength(2);
	});
});

describe('places', () => {
	const hosts = (): string[] => urls().map((url) => url.host);
	const around = { near: '48.877,2.337', language: 'fr' as const };

	it('finds in the company register a venue OpenStreetMap lacks', async () => {
		const { items, attribution } = await suggest('places', 'HEAVA', around);

		expect(items[0]).toEqual({
			id: 'S10474602900024',
			title: 'Heava St Lazare',
			subtitle: '14 Rue Saint-Lazare, Paris',
			near: '48.87689,2.33795'
		});
		expect(attribution).toContain('Annuaire des Entreprises');
		expect(urls().at(-1)?.searchParams.get('departement')).toBe('75');
		const before = fetched.mock.calls.length;
		const held = await details('places', ['S10474602900024'], 'fr');
		expect(held.get('S10474602900024')?.values).toEqual({
			address: '14 Rue Saint-Lazare',
			city: 'Paris',
			full: '14 Rue Saint-Lazare, 75009 Paris'
		});
		expect(fetched.mock.calls).toHaveLength(before);
	});

	it('asks the register when the only namesakes are far away', async () => {
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'photon.komoot.io'
				? answers({
						features: [
							{
								properties: { osm_type: 'N', osm_id: 7, name: 'Heava', city: 'La Broque' },
								geometry: { coordinates: [7.21, 48.47] }
							}
						]
					})(url, options)
				: recorded(url, options)
		);

		const { items } = await suggest('places', 'HEAVA', around);

		expect(items.map((one) => one.id)).toEqual(['S10474602900024', 'N7']);
	});

	it('reads a venue of the register again once forgotten', async () => {
		const held = await details('places', ['S10474602900024']);

		expect(held.get('S10474602900024')?.title).toBe('Heava St Lazare');
		expect(urls()[0].searchParams.get('q')).toBe('10474602900024');
	});

	it.each([
		['a name OpenStreetMap has nearby', 'Le Procop', '48.853,2.338'],
		['a point outside France', 'HEAVA', '51.5,-0.12'],
		['a name too short to tell', 'HEA', '48.877,2.337']
	])('leaves the register alone for %s', async (_why, q, near) => {
		await suggest('places', q, { near });

		expect(hosts()).not.toContain('recherche-entreprises.api.gouv.fr');
	});

	it('never shows a sole trader who has no shop sign, nor a closed shop', async () => {
		const shop = {
			siret: '12345678900012',
			adresse: '3 RUE HAUTE 75009 PARIS',
			latitude: '48.877',
			longitude: '2.337',
			etat_administratif: 'A',
			liste_enseignes: null
		};
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'recherche-entreprises.api.gouv.fr'
				? answers({
						results: [
							{
								nom_complet: 'JEANNE HEAVA',
								nature_juridique: '1000',
								matching_etablissements: [shop]
							},
							{
								nom_complet: 'HEAVA ANCIEN',
								nature_juridique: '5499',
								matching_etablissements: [{ ...shop, etat_administratif: 'F' }]
							}
						]
					})(url, options)
				: recorded(url, options)
		);

		const { items } = await suggest('places', 'Heava', around);

		expect(items.filter((one) => one.id.startsWith('S'))).toEqual([]);
	});

	it('keeps the street and town when OpenStreetMap tags cannot be read', async () => {
		await suggest('places', 'Le Procop', { near: '48.853,2.338' });
		fetched.mockImplementation(answers({}, 504));

		const held = await details('places', ['N2386622236']);

		expect(held.get('N2386622236')).toEqual({
			title: 'Le Procope',
			values: {
				address: "Rue de l'Ancienne Comédie",
				city: 'Paris',
				full: expect.stringContaining('Paris')
			}
		});

		fetched.mockImplementation(recorded);
		const again = await details('places', ['N2386622236']);
		expect(again.get('N2386622236')?.values.cuisine).toBe('French');
	});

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
				full: "Rue de l'Ancienne Comédie, 75006 Paris",
				cuisine: 'French',
				website: 'https://www.procope.com'
			}
		});
		expect(urls().at(-1)?.host).toBe('overpass-api.de');
		expect(urls().at(-1)?.searchParams.get('data')).toContain('node(id:2386622236);');
	});

	it('reads the picked venue’s name in the language asked', async () => {
		fetched.mockImplementation(
			answers({
				elements: [{ type: 'node', id: 7, tags: { name: '東京タワー', 'name:en': 'Tokyo Tower' } }]
			})
		);

		expect((await details('places', ['N7'], 'en')).get('N7')?.title).toBe('Tokyo Tower');
		expect((await details('places', ['N7'], 'fr')).get('N7')?.title).toBe('東京タワー');
	});

	it('keeps what OpenStreetMap holds when the register is down', async () => {
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'recherche-entreprises.api.gouv.fr'
				? answers({}, 503)(url, options)
				: recorded(url, options)
		);

		const held = await details('places', ['N2386622236', 'S10474602900024']);

		expect([...held.keys()]).toEqual(['N2386622236']);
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

describe('what the acceptance found', () => {
	const places = (names: [number, string, number, number][]) => ({
		features: names.map(([osm_id, name, lat, lon]) => ({
			properties: { osm_type: 'N', osm_id, name },
			geometry: { coordinates: [lon, lat] }
		}))
	});

	it.each([
		['Pink Mama', 'Pink Mam'],
		['Le Richer', 'Richer']
	])('asks looser for %s when nothing close answers', async (typed, loose) => {
		fetched.mockImplementation((url, options) =>
			answers(
				(url as URL).searchParams.get('q') === loose
					? places([[2, 'Found', 48.88, 2.33]])
					: places([[1, 'Pink Mama', 31.2, 121.8]])
			)(url, options)
		);

		const { items } = await suggest('places', typed, { near: '48.877,2.341' });

		expect(items.map((one) => one.title)).toEqual(['Found', 'Pink Mama']);
	});

	it('keeps to the lands around the point, namesakes across the world left out', async () => {
		fetched.mockImplementation((url, options) =>
			answers(
				(url as URL).searchParams.has('bbox')
					? places([[1, 'Plomberie Claude', 48.85, 2.44]])
					: places([[2, 'Plomberie', 35.7, 4.54]])
			)(url, options)
		);

		const { items } = await suggest('places', 'plomberie', { near: '48.877,2.341' });

		expect(items.map((one) => one.title)).toEqual(['Plomberie Claude']);
		expect(urls()[0].searchParams.get('bbox')).toBe('1.65609,48.42655,3.02591,49.32745');
	});

	it('keeps the box on the map beside the date line', async () => {
		fetched.mockImplementation(answers(places([[1, 'Noma', -16.8, 179.98]])));

		await suggest('places', 'noma', { near: '-16.8,179.98' });

		expect(urls()[0].searchParams.get('bbox')?.split(',')[2]).toBe('180.00000');
	});

	it('looks everywhere when nothing around the point answers', async () => {
		fetched.mockImplementation((url, options) =>
			answers(
				(url as URL).searchParams.has('bbox') ? places([]) : places([[2, 'Noma', 55.68, 12.61]])
			)(url, options)
		);

		const { items } = await suggest('places', 'noma', { near: '48.877,2.341' });

		expect(items.map((one) => one.title)).toContain('Noma');
	});

	it('asks once when enough close names answer', async () => {
		fetched.mockImplementation(answers(places([[1, 'Le Procope', 48.85, 2.33]])));

		await suggest('places', 'Le Procope', { near: '48.853,2.338' });

		expect(fetched).toHaveBeenCalledTimes(1);
	});

	it('answers a slow provider from the cache on the next try', async () => {
		vi.useFakeTimers();
		fetched.mockImplementation(
			(url, options) => new Promise((done) => setTimeout(() => done(recorded(url, options)), 8000))
		);

		const first = suggest('books', 'notre-dame de paris');
		await vi.advanceTimersByTimeAsync(5000);
		expect((await first).items).toEqual([]);
		await vi.advanceTimersByTimeAsync(4000);

		expect((await suggest('books', 'notre-dame de paris')).items.length).toBeGreaterThan(0);
		expect(fetched).toHaveBeenCalledTimes(1);
	});

	it('drops a product said to hold more energy than pure fat', async () => {
		const product = { code: '3017620422003', product_name: 'Pain' };
		fetched.mockImplementation(
			answers({ hits: [{ ...product, nutriments: { 'energy-kcal_100g': 1555.6 } }] })
		);

		expect((await suggest('foods', 'zzz')).items).toEqual([]);
	});

	it.each([
		[['Gallimard'], '9782070360024'],
		[['Independently Published'], undefined],
		[undefined, undefined]
	])('takes an ISBN from a publisher’s edition only: %s', async (publisher, isbn) => {
		const edition = {
			title: 'L’Étranger',
			language: ['fre'],
			isbn: ['9782070360024'],
			publisher
		};
		fetched.mockImplementation(
			answers({
				docs: [{ key: '/works/OL1W', title: 'L’Étranger', editions: { docs: [edition] } }]
			})
		);

		await inLocale('fr', () => suggest('books', 'l’étranger'));
		const held = await inLocale('fr', () => details('books', ['OL1W']));

		expect(held.get('OL1W')?.values.isbn).toBe(isbn);
	});

	it('names a genre as a person says it', async () => {
		const label = (fr: string) => ({ labels: { fr: { value: fr } } });
		const genres = [
			'film et téléfilm d’action',
			'cinéma de science-fiction',
			'film ou téléfilm biographique',
			'adaptation d’une œuvre littéraire au cinéma'
		];
		const claims = genres.map((_, at) => ({
			mainsnak: { datavalue: { value: { id: `Q${at + 1}` } } }
		}));
		fetched.mockImplementation((url, options) => {
			const film = (url as URL).searchParams.get('props') === 'labels|claims';
			const entities = film
				? { Q9: { ...label('Film'), claims: { P136: claims } } }
				: Object.fromEntries(genres.map((genre, at) => [`Q${at + 1}`, label(genre)]));
			return answers({ entities })(url, options);
		});

		const held = await inLocale('fr', () => details('films', ['Q9']));

		expect(held.get('Q9')?.values.genres).toBe('Action; Science-fiction; Biographique');
	});

	it('tells a table’s language by its names', () => {
		const table = (name: string, fields: string[]) => {
			const ws = new Workspace();
			const hlc = new Hlc('test');
			const commit = (changes: Change[]) =>
				changes.forEach((change) => ws.stamp(change, hlc.tick()));
			const base = createBase(ws, 'Mine');
			commit(base.changes);
			const made = createTable(
				ws,
				base.id,
				name,
				fields.map((field) => ({ name: field, type: 'text' as const })),
				() => []
			);
			commit(made.changes);
			return tableLanguage(ws, made.id);
		};

		expect(table('Restaurants', ['Nom', 'Adresse', 'Cuisine'])).toBe('fr');
		expect(table('Restaurants', ['Name', 'Address', 'Cuisine'])).toBe('en');
		expect(table('Films', ['X'])).toBeNull();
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

describe('a source that is slow, empty or forgotten', () => {
	const never = () => new Promise<never>(() => {});
	const near = '48.877,2.337';

	it('does not hide the places found while the company register is slow', async () => {
		vi.useFakeTimers();
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'recherche-entreprises.api.gouv.fr' ? never() : recorded(url, options)
		);
		const asked = suggest('places', 'zzzz', { near });
		await vi.advanceTimersByTimeAsync(5000);

		expect(urls().some((url) => url.host === 'recherche-entreprises.api.gouv.fr')).toBe(true);
		expect((await asked).items.length).toBeGreaterThan(0);
	});

	it('does not hide OpenStreetMap’s streets while the French base is slow', async () => {
		vi.useFakeTimers();
		fetched.mockImplementation(async (url, options) =>
			(url as URL).host === 'data.geopf.fr' ? never() : recorded(url, options)
		);
		const asked = suggest('address', '33 ru', { near });
		await vi.advanceTimersByTimeAsync(5000);

		expect((await asked).items.length).toBeGreaterThan(0);
	});

	it('keeps what the search knew of a place Overpass says nothing about', async () => {
		const [first] = (await suggest('places', 'chez', { near })).items;
		fetched.mockImplementation(answers({ elements: [] }));

		const held = await details('places', [first.id]);
		expect(held.get(first.id)?.title).toBe(first.title);
		expect(held.get(first.id)?.values.city).toBeTruthy();
		const reads = fetched.mock.calls.length;
		await details('places', [first.id]);
		expect(fetched.mock.calls.length).toBeGreaterThan(reads);
	});

	it('still knows a street’s town after many other searches', async () => {
		const [first] = (await suggest('address', '33 ru', { near })).items;
		for (let other = 0; other < 80; other += 1) {
			const features = Array.from({ length: 8 }, (_, at) => ({
				properties: { id: `x${other}_${at}`, name: `Rue ${other} ${at}`, score: 0.9 }
			}));
			fetched.mockImplementation(answers({ features }));
			await suggest('address', `rue ${other}`);
		}

		const held = await details('address', [first.id]);
		expect(held.get(first.id)?.values.city).toBe('Paris');
	});
});
