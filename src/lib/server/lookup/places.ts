import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import { fold } from './match.ts';
import { REACH_KM, inFrance, km } from './france.ts';
import { register, registeredById } from './register.ts';
import type { Registered } from './register.ts';
import type { Source } from './source.ts';
import {
	getJson,
	list,
	record,
	spaced,
	str,
	urlWith,
	valuesOf,
	wholeAddress,
	within
} from './source.ts';

const PHOTON = 'https://photon.komoot.io/api/';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

// Without a kind, a venue's first letters return villages and streets.
const VENUES = ['amenity', 'tourism', 'shop', 'leisure'];
const AREAS = ['place', 'boundary:administrative'];

function boxAround(lat: number, lon: number): string {
	const up = REACH_KM / 111;
	const across = up / Math.cos((lat * Math.PI) / 180);
	return [
		Math.max(-180, lon - across),
		Math.max(-90, lat - up),
		Math.min(180, lon + across),
		Math.min(90, lat + up)
	]
		.map((n) => n.toFixed(5))
		.join(',');
}

// A public instance shared by everyone: one request a second is polite.
const overpassTurn = spaced(1000);

function street(address: Record<string, unknown>): string {
	return [str(address.housenumber), str(address.street)].filter(Boolean).join(' ');
}

// What a search knew of each place: OpenStreetMap's own tags often leave the town out.
type Searched = { title: string; address: string; postcode: string; city: string };

const searched = new Map<string, Searched>();
const SEARCHED = 2000;

function remember(id: string, place: Searched): void {
	searched.delete(id);
	if (searched.size >= SEARCHED) searched.delete(searched.keys().next().value as string);
	searched.set(id, place);
}

/** The first of OpenStreetMap's `;`-separated cuisines that has a name. */
function cuisineOf(value: unknown): string {
	const names = words.cuisines as Record<string, string>;
	for (const slug of str(value).split(';')) {
		const key = slug.trim().toLowerCase();
		if (Object.hasOwn(names, key)) return names[key];
	}
	return '';
}

function webAddress(value: unknown): string {
	const url = str(value);
	return /^https?:\/\//iu.test(url) ? url : '';
}

type Place = Found & { at: [number, number] | null };

const OSM = /^[NWR]\d/u;

// Photon forgives little: without its article, or a letter short, a name is read as a beginning.
function looser(q: string): string {
	const bare = q.replace(/^(le |la |les |l['’]|the )/iu, '');
	return bare !== q ? bare : q.replace(/(?<=\p{L}{3})\p{L}$/u, '');
}

function itemOf(id: string, tags: Record<string, unknown>, language: Locale): Item {
	const tag = (name: string): string => str(tags[`addr:${name}`]) || str(tags[`contact:${name}`]);
	const own = { housenumber: tag('housenumber'), street: tag('street') || tag('place') };
	const found = searched.get(id);
	const address = found?.address || street(own);
	const city = found?.city || tag('city');
	return {
		title: str(tags[`name:${language}`]) || str(tags.name) || (found?.title ?? ''),
		values: valuesOf({
			address,
			city,
			full: wholeAddress(address, found?.postcode || tag('postcode'), city),
			cuisine: cuisineOf(tags.cuisine),
			website: webAddress(tags.website) || webAddress(tags['contact:website'])
		})
	};
}

const KINDS = { N: 'node', W: 'way', R: 'relation' } as const;

// The public instance is often slow or down, and a pick from a search only lacks the extras.
const EXTRAS_WAIT_MS = 3000;

const REGISTER_WAIT_MS = 2000;

async function tagged(
	ids: string[],
	language: Locale
): Promise<[string, Item, partial?: boolean][]> {
	const wanted = Object.entries(KINDS).flatMap(([letter, kind]) => {
		const numbers = ids.filter((id) => id.startsWith(letter)).map((id) => id.slice(1));
		return numbers.length === 0 ? [] : [`${kind}(id:${numbers.join(',')});`];
	});
	const known = ids.filter((id) => searched.has(id));
	let answer: unknown;
	try {
		await overpassTurn();
		answer = await getJson(
			urlWith(OVERPASS, { data: `[out:json][timeout:10];(${wanted.join('')});out tags;` }),
			undefined,
			known.length === ids.length ? EXTRAS_WAIT_MS : undefined
		);
	} catch (error) {
		if (known.length === 0) throw error;
		console.warn('lookup overpass:', error instanceof Error ? error.message : error);
		return known.map((id) => [id, itemOf(id, {}, language), true]);
	}
	const read = list(record(answer).elements).map((value): [string, Item, partial?: boolean] => {
		const element = record(value);
		const id = `${str(element.type).charAt(0).toUpperCase()}${String(element.id)}`;
		return [id, itemOf(id, record(element.tags), language)];
	});
	const absent = known.filter((id) => read.every(([one]) => one !== id));
	return [
		...read,
		...absent.map((id): [string, Item, true] => [id, itemOf(id, {}, language), true])
	];
}

export const places: Source = {
	id: /^(?:[NWR]\d{1,19}|S\d{14})$/u,

	async search(q, { language, near, area }) {
		const [lat, lon] = near === null ? [] : near.split(',');
		const centre: [number, number] | null = near === null ? null : [Number(lat), Number(lon)];
		// A town is looked up to set the point itself: only venues are held around it.
		const around = area || centre === null ? null : boxAround(...centre);
		const search = async (terms: string, box = around): Promise<Place[]> => {
			const answer = await getJson(
				urlWith(PHOTON, {
					q: terms,
					lang: language,
					limit: '8',
					osm_tag: area ? AREAS : VENUES,
					...(near === null ? {} : { lat, lon }),
					...(box === null ? {} : { bbox: box })
				})
			);
			return list(record(answer).features).flatMap((feature) => {
				const properties = record(record(feature).properties);
				const [x, y] = list(record(record(feature).geometry).coordinates);
				const id = `${str(properties.osm_type)}${String(properties.osm_id)}`;
				const title = str(properties.name);
				if (!OSM.test(id) || title === '') return [];
				remember(id, {
					title,
					address: street(properties),
					postcode: str(properties.postcode),
					city: str(properties.city)
				});
				const at: Place['at'] = typeof x === 'number' && typeof y === 'number' ? [y, x] : null;
				const subtitle = [street(properties), str(properties.city), str(properties.country)]
					.filter(Boolean)
					.join(', ');
				return [{ id, title, subtitle, at }];
			});
		};

		const all = await search(q);
		const answers = (place: Place): boolean =>
			fold(place.title).includes(fold(q)) &&
			(centre === null || (place.at !== null && km(centre, place.at) <= REACH_KM));
		const close = all.filter(answers);
		const loose = looser(q);
		const more =
			close.length < (near === null ? 3 : 1) && loose !== q
				? await search(loose).catch((): Place[] => [])
				: [];
		// Only a name OpenStreetMap lacks goes to the register, so no other waits for it.
		const lacked =
			!area &&
			q.length >= 4 &&
			close.length === 0 &&
			!more.some(answers) &&
			(centre === null ? language === 'fr' : inFrance(...centre));
		let partial = false;
		const registered = lacked
			? await within(REGISTER_WAIT_MS, register(q, centre)).catch(
					(error: unknown): Registered[] => {
						partial = true;
						console.warn('lookup register:', error instanceof Error ? error.message : error);
						return [];
					}
				)
			: [];

		// Photon's bias alone lets namesakes across the world in: they show only when nothing is around.
		const elsewhere =
			around !== null && all.length + more.length + registered.length === 0
				? await search(q, null)
				: [];

		// Photon repeats an object that carries two of the tags asked for.
		const unique = new Map(
			[...close, ...registered, ...more, ...all, ...elsewhere].map((place) => [place.id, place])
		);
		return {
			found: [...unique.values()].slice(0, 8).map(({ id, title, subtitle, at }) => ({
				id,
				title,
				subtitle,
				...(at === null ? {} : { near: `${at[0].toFixed(5)},${at[1].toFixed(5)}` })
			})),
			known: registered.map(({ id, item }): [string, Item] => [id, item]),
			partial
		};
	},

	async items(ids, language) {
		const mapped = ids.filter((id) => OSM.test(id));
		const [osm, companies] = await Promise.all([
			mapped.length === 0 ? [] : tagged(mapped, language),
			Promise.all(
				ids
					.filter((id) => !OSM.test(id))
					.map((id) =>
						registeredById(id.slice(1)).catch((error: unknown) => {
							console.warn('lookup register:', error instanceof Error ? error.message : error);
							return [];
						})
					)
			)
		]);
		return [...osm, ...companies.flat()];
	},

	credits: (ids) => [
		...(ids.some((id) => OSM.test(id)) ? [words.credits.openStreetMap] : []),
		...(ids.some((id) => !OSM.test(id)) ? [words.credits.register] : [])
	]
};
