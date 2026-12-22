import type { Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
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
		const answer = await getJson(
			urlWith(PHOTON, {
				q,
				lang: language,
				limit: '8',
				osm_tag: area ? AREAS : VENUES,
				...(near === null ? {} : { lat, lon })
			})
		);
		const found = [];
		// Photon repeats an object that carries two of the tags asked for.
		const seen = new Set<string>();
		for (const feature of list(record(answer).features)) {
			const properties = record(record(feature).properties);
			const [x, y] = list(record(record(feature).geometry).coordinates);
			const id = `${str(properties.osm_type)}${String(properties.osm_id)}`;
			const title = str(properties.name);
			if (!places.id.test(id) || title === '' || seen.has(id)) continue;
			seen.add(id);
			found.push({
				id,
				title,
				subtitle: [street(properties), str(properties.city), str(properties.country)]
					.filter(Boolean)
					.join(', '),
				...(typeof x === 'number' && typeof y === 'number'
					? { near: `${y.toFixed(5)},${x.toFixed(5)}` }
					: {})
			});
		}
		return { found };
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
