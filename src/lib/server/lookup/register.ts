/** The French state's company register, for the venues OpenStreetMap doesn't know yet. */
import type { Found, Item } from '../../core/lookup.ts';
import { REACH_KM, km } from './france.ts';
import { fold } from './match.ts';
import { getJson, list, record, spaced, str, urlWith, valuesOf, wholeAddress } from './source.ts';

const SEARCH = 'https://recherche-entreprises.api.gouv.fr/search';
const REVERSE = 'https://data.geopf.fr/geocodage/reverse';

export type Registered = Found & { at: [number, number] | null; item: Item };

// The register allows seven requests a second.
const turn = spaced(150);

// A sole trader without a shop sign goes by their own name, often at their home.
const PERSON = '1000';

const SMALL = new Set([
	'à',
	'au',
	'aux',
	'd',
	'de',
	'des',
	'du',
	'en',
	'et',
	'l',
	'la',
	'le',
	'les'
]);

/** The register writes in capitals. */
function written(text: string): string {
	return text
		.toLowerCase()
		.replace(/\p{L}+/gu, (word, at: number) =>
			at > 0 && SMALL.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)
		);
}

/** Département code of a point, from the address nearest to it. */
const departments = new Map<string, string>();

async function departmentOf([lat, lon]: [number, number]): Promise<string> {
	const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
	const known = departments.get(key);
	if (known !== undefined) return known;
	const answer = await getJson(
		urlWith(REVERSE, { lat: String(lat), lon: String(lon), limit: '1' })
	);
	const [nearest] = list(record(answer).features);
	const city = str(record(record(nearest).properties).citycode);
	const department = city.slice(0, city.startsWith('97') ? 3 : 2);
	if (departments.size >= 500) departments.clear();
	departments.set(key, department);
	return department;
}

function venues(answer: unknown): { siret: string; names: string[]; venue: Registered }[] {
	return list(record(answer).results).flatMap((value) => {
		const company = record(value);
		return list(company.matching_etablissements).flatMap((each) => {
			const shop = record(each);
			const signs = [...list(shop.liste_enseignes).map(str), str(shop.nom_commercial)].filter(
				Boolean
			);
			if (shop.etat_administratif !== 'A') return [];
			if (signs.length === 0 && company.nature_juridique === PERSON) return [];
			const names = [...signs, str(company.nom_complet)].filter(
				(name) => name !== '' && !name.startsWith('[')
			);
			const siret = str(shop.siret);
			const [, road, postcode, city] = /^(.*?)\s*\b(\d{5})\s+(.+)$/u.exec(str(shop.adresse)) ?? [];
			if (!/^\d{14}$/u.test(siret) || names.length === 0 || !road) return [];
			const lat = Number(shop.latitude ?? Number.NaN);
			const lon = Number(shop.longitude ?? Number.NaN);
			const at: Registered['at'] = lat !== 0 && lon !== 0 && lat && lon ? [lat, lon] : null;
			const title = written(names[0]);
			const address = written(road);
			const town = written(city);
			return [
				{
					siret,
					names,
					venue: {
						id: `S${siret}`,
						title,
						subtitle: `${address}, ${town}`,
						at,
						item: {
							title,
							values: valuesOf({ address, city: town, full: wholeAddress(address, postcode, town) })
						}
					}
				}
			];
		});
	});
}

export async function register(q: string, near: [number, number] | null): Promise<Registered[]> {
	const department = near === null ? '' : await departmentOf(near);
	await turn();
	const answer = await getJson(
		urlWith(SEARCH, {
			q,
			per_page: '10',
			etat_administratif: 'A',
			...(department === '' ? {} : { departement: department })
		})
	);
	const typed = fold(q);
	return venues(answer)
		.filter(
			({ names, venue }) =>
				names.some((name) => fold(name).includes(typed)) &&
				(near === null || (venue.at !== null && km(near, venue.at) <= REACH_KM))
		)
		.map(({ names, venue }) => {
			// The name typed, when the venue goes by several.
			const title = written(names.find((name) => fold(name).includes(typed)) ?? names[0]);
			return { ...venue, title, item: { ...venue.item, title } };
		})
		.slice(0, 5);
}

export async function registeredById(siret: string): Promise<[string, Item][]> {
	await turn();
	const answer = await getJson(urlWith(SEARCH, { q: siret, per_page: '1' }));
	return venues(answer)
		.filter((one) => one.siret === siret)
		.map(({ venue }) => [venue.id, venue.item]);
}
