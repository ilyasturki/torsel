import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import { fold } from './match.ts';
import type { Source } from './source.ts';
import { getJson, list, record, spaced, str, urlWith, valuesOf } from './source.ts';

const PHOTON = 'https://photon.komoot.io/api/';
const NOMINATIM = 'https://nominatim.openstreetmap.org/lookup';

// Without a kind, a venue's first letters return villages and streets.
const VENUES = ['amenity', 'tourism', 'shop', 'leisure'];
const AREAS = ['place', 'boundary:administrative'];

// Nominatim's policy: at most one request a second, and none for suggestions.
const nominatimTurn = spaced(1000);

function street(address: Record<string, unknown>): string {
	const road = str(address.road) || str(address.pedestrian) || str(address.street);
	return [str(address.house_number) || str(address.housenumber), road].filter(Boolean).join(' ');
}

function cityOf(address: Record<string, unknown>): string {
	return (
		str(address.city) ||
		str(address.town) ||
		str(address.village) ||
		str(address.municipality) ||
		str(address.hamlet)
	);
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

const REACH_KM = 50;

function km([lat, lon]: [number, number], [toLat, toLon]: [number, number]): number {
	const east = (toLon - lon) * Math.cos((lat * Math.PI) / 180);
	return Math.hypot(toLat - lat, east) * 111;
}

// Photon forgives little: without its article, or a letter short, a name is read as a beginning.
function looser(q: string): string {
	const bare = q.replace(/^(le |la |les |l['’]|the )/iu, '');
	return bare !== q ? bare : q.replace(/(?<=\p{L}{3})\p{L}$/u, '');
}

function itemOf(entry: Record<string, unknown>): Item {
	const address = record(entry.address);
	const tags = record(entry.extratags);
	return {
		title: str(entry.name),
		values: valuesOf({
			address: street(address),
			city: cityOf(address),
			cuisine: cuisineOf(tags.cuisine),
			website: webAddress(tags.website) || webAddress(tags['contact:website'])
		})
	};
}

export const places: Source = {
	id: /^[NWR]\d{1,19}$/u,

	async search(q, { language, near, area }) {
		const [lat, lon] = near === null ? [] : near.split(',');
		const search = async (terms: string): Promise<Place[]> => {
			const answer = await getJson(
				urlWith(PHOTON, {
					q: terms,
					lang: language,
					limit: '8',
					osm_tag: area ? AREAS : VENUES,
					...(near === null ? {} : { lat, lon })
				})
			);
			return list(record(answer).features).flatMap((feature) => {
				const properties = record(record(feature).properties);
				const [x, y] = list(record(record(feature).geometry).coordinates);
				const id = `${str(properties.osm_type)}${String(properties.osm_id)}`;
				const title = str(properties.name);
				if (!places.id.test(id) || title === '') return [];
				const at: Place['at'] = typeof x === 'number' && typeof y === 'number' ? [y, x] : null;
				const subtitle = [street(properties), str(properties.city), str(properties.country)]
					.filter(Boolean)
					.join(', ');
				return [{ id, title, subtitle, at }];
			});
		};

		const all = await search(q);
		const centre: [number, number] | null = near === null ? null : [Number(lat), Number(lon)];
		const close = all.filter(
			(place) =>
				fold(place.title).includes(fold(q)) &&
				(centre === null || (place.at !== null && km(centre, place.at) <= REACH_KM))
		);
		const loose = looser(q);
		const more =
			close.length < (near === null ? 3 : 1) && loose !== q
				? await search(loose).catch((): Place[] => [])
				: [];
		// Photon repeats an object that carries two of the tags asked for.
		const unique = new Map([...close, ...more, ...all].map((place) => [place.id, place]));
		return {
			found: [...unique.values()].slice(0, 8).map(({ at, ...found }) => ({
				...found,
				...(at === null ? {} : { near: `${at[0].toFixed(5)},${at[1].toFixed(5)}` })
			}))
		};
	},

	async items(ids, language: Locale) {
		await nominatimTurn();
		const answer = await getJson(
			urlWith(NOMINATIM, {
				osm_ids: ids.join(','),
				format: 'jsonv2',
				addressdetails: '1',
				extratags: '1',
				'accept-language': language
			})
		);
		return list(answer).map((value) => {
			const entry = record(value);
			const id = `${str(entry.osm_type).charAt(0).toUpperCase()}${String(entry.osm_id)}`;
			return [id, itemOf(entry)];
		});
	},

	credits: () => [words.credits.openStreetMap]
};
