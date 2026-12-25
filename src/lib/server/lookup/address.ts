import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import type { Source } from './source.ts';
import { getJson, list, record, str, urlWith, valuesOf } from './source.ts';

const BAN = 'https://data.geopf.fr/geocodage/search';
const PHOTON = 'https://photon.komoot.io/api/';

const OSM = /^[NWR]\d{1,19}$/u;

// Below it the French base is answering a foreign address with a French street.
const SURE = 0.45;

// South, west, north, east of the lands the French base covers.
const FRANCE = [
	[41.2, -5.3, 51.2, 9.7],
	[14.3, -61.9, 18.2, -60.7],
	[2, -54.7, 5.9, -51.5],
	[-21.5, 55.1, -20.7, 55.9],
	[-13.1, 44.9, -12.5, 45.4]
];

function inFrance(lat: number, lon: number): boolean {
	return FRANCE.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e);
}

type Hit = { id: string; street: string; postcode: string; city: string; country: string };

function hit(value: Hit): { found: Found; item: Item } {
	const town = [value.postcode, value.city].filter(Boolean).join(' ');
	const subtitle = [town, value.country].filter(Boolean).join(', ');
	return {
		found: { id: value.id, title: value.street, subtitle },
		item: {
			title: value.street,
			values: valuesOf({
				postcode: value.postcode,
				city: value.city,
				full: [value.street, town, value.country].filter(Boolean).join(', ')
			})
		}
	};
}

async function french(q: string, near: string[]): Promise<(Hit & { score: number })[]> {
	const [lat, lon] = near;
	const answer = await getJson(
		urlWith(BAN, { q, limit: '8', index: 'address', ...(lat ? { lat, lon } : {}) })
	);
	return list(record(answer).features).flatMap((feature) => {
		const properties = record(record(feature).properties);
		const id = str(properties.id);
		const street = str(properties.name);
		if (!address.id.test(id) || OSM.test(id) || street === '') return [];
		return [
			{
				id,
				street,
				postcode: str(properties.postcode),
				city: str(properties.city),
				country: '',
				score: typeof properties.score === 'number' ? properties.score : 0
			}
		];
	});
}

async function world(q: string, near: string[], language: Locale): Promise<Hit[]> {
	const [lat, lon] = near;
	const answer = await getJson(
		urlWith(PHOTON, {
			q,
			lang: language,
			limit: '8',
			layer: ['house', 'street'],
			...(lat ? { lat, lon } : {})
		})
	);
	return list(record(answer).features).flatMap((feature) => {
		const properties = record(record(feature).properties);
		const id = `${str(properties.osm_type)}${String(properties.osm_id)}`;
		const number = str(properties.housenumber);
		const road = str(properties.street) || str(properties.name);
		const street = [number, road].filter(Boolean).join(' ');
		// A "house" without a number is a building that has a name, which here reads as noise.
		if (!OSM.test(id) || road === '' || (properties.type !== 'street' && number === '')) return [];
		return [
			{
				id,
				street,
				postcode: str(properties.postcode),
				city: str(properties.city),
				country: str(properties.country)
			}
		];
	});
}

export const address: Source = {
	id: /^[\w.-]{1,60}$/u,

	async search(q, { language, near }) {
		const point = near === null ? [] : near.split(',');
		const abroad = near !== null && !inFrance(Number(point[0]), Number(point[1]));
		let failed = false;
		const orNone = async <T>(call: Promise<T[]>): Promise<T[]> =>
			call.catch((error: unknown): T[] => {
				failed = true;
				console.warn('lookup address:', error instanceof Error ? error.message : error);
				return [];
			});

		let hits: Hit[] = [];
		if (!abroad) {
			const answers = await orNone(french(q, point));
			hits = answers.filter((one) => one.score >= SURE);
			if (hits.length === 0) {
				hits = await orNone(world(q, point, language));
				if (hits.length === 0) hits = answers;
			}
		} else {
			hits = await orNone(world(q, point, language));
			if (hits.length === 0) {
				hits = (await orNone(french(q, []))).filter((one) => one.score >= SURE);
			}
		}

		// Photon returns a street once for each piece of it.
		const unique = new Map(hits.map(hit).map((one) => [one.item.values.full, one] as const));
		const kept = [...unique.values()].slice(0, 8);
		return {
			found: kept.map((one) => one.found),
			known: kept.map((one): [string, Item] => [one.found.id, one.item]),
			partial: failed
		};
	},

	// What a search returned is all there is to an address.
	items: async () => [],

	credits: (ids) => [
		...(ids.some((id) => !OSM.test(id)) ? [words.credits.addresses] : []),
		...(ids.some((id) => OSM.test(id)) ? [words.credits.openStreetMap] : [])
	]
};
