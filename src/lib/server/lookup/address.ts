import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import { communeOf } from './commune.ts';
import { inFrance } from './france.ts';
import type { Source } from './source.ts';
import { getJson, list, record, str, urlWith, valuesOf, within } from './source.ts';
import type { Street } from './street.ts';
import { matching } from './street.ts';

const BAN = 'https://data.geopf.fr/geocodage/search';
const PHOTON = 'https://photon.komoot.io/api/';

const OSM = /^[NWR]\d{1,19}$/u;

// Below it the French base is answering a foreign address with a French street.
const SURE = 0.45;

type Hit = Street & { id: string };

// In France OpenStreetMap only completes the French base: it never holds its answer back.
const SECOND_MS = 3000;

// Each question to the French base, so one that is slow leaves the other answers to show.
const BASE_MS = 3000;

// The French base loses a street as the first letters of its next word are typed.
const unfinished = /^(.*\p{L}{2}.*?)\s+\p{L}{1,2}$/u;

function at(feature: unknown): [number, number] | null {
	const [lon, lat] = list(record(record(feature).geometry).coordinates);
	return typeof lat === 'number' && typeof lon === 'number' ? [lat, lon] : null;
}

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

async function french(
	q: string,
	near: string[],
	limit: number,
	citycode?: string
): Promise<(Hit & { score: number })[]> {
	const [lat, lon] = near;
	const answer = await getJson(
		urlWith(BAN, {
			q,
			limit: String(limit),
			index: 'address',
			...(citycode ? { citycode } : {}),
			...(lat ? { lat, lon } : {})
		})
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
				at: at(feature),
				score: typeof properties.score === 'number' ? properties.score : 0
			}
		];
	});
}

async function world(
	q: string,
	near: string[],
	language: Locale,
	limit: number,
	{ timeoutMs, unsaid }: { timeoutMs?: number; unsaid?: string } = {}
): Promise<Hit[]> {
	const [lat, lon] = near;
	const answer = await getJson(
		urlWith(PHOTON, {
			q,
			lang: language,
			limit: String(limit),
			layer: ['house', 'street'],
			...(lat ? { lat, lon } : {})
		}),
		undefined,
		timeoutMs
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
				// An address at home is written without its country.
				country: str(properties.countrycode) === unsaid ? '' : str(properties.country),
				at: at(feature)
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
			const middle: [number, number] | null =
				near === null ? null : [Number(point[0]), Number(point[1])];
			// The French base ranks by score and matches first letters poorly, so it is not asked alone.
			const inCommune = async (): Promise<(Hit & { score: number })[]> => {
				const code = middle === null ? '' : await communeOf(middle);
				if (code === '') return [];
				const before = unfinished.exec(q)?.[1];
				const asked = before === undefined ? [q] : [q, before];
				const answers = await Promise.all(asked.map((one) => french(one, point, 8, code)));
				return answers.flat();
			};
			const [around, local, others] = await Promise.all([
				orNone(within(BASE_MS, french(q, point, 20))),
				orNone(within(BASE_MS, inCommune())),
				orNone(world(q, point, language, 15, { timeoutMs: SECOND_MS, unsaid: 'FR' }))
			]);
			const answers = [...around, ...local];
			hits = matching(q, [...answers, ...others], middle);
			if (hits.length === 0) hits = answers.filter((one) => one.score >= SURE);
			if (hits.length === 0) hits = others;
			if (hits.length === 0) hits = answers;
		} else {
			hits = await orNone(world(q, point, language, 8));
			if (hits.length === 0) {
				hits = (await orNone(french(q, [], 8))).filter((one) => one.score >= SURE);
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
