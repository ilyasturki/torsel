import { getJson, list, record, str, urlWith } from './source.ts';

const REVERSE = 'https://data.geopf.fr/geocodage/reverse';

const communes = new Map<string, string>();

/** INSEE code of a point's commune, an arrondissement in Paris, from the address nearest to it. */
export async function communeOf([lat, lon]: [number, number]): Promise<string> {
	const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
	const known = communes.get(key);
	if (known !== undefined) return known;
	const answer = await getJson(
		urlWith(REVERSE, { lat: String(lat), lon: String(lon), limit: '1' })
	);
	const [nearest] = list(record(answer).features);
	const commune = str(record(record(nearest).properties).citycode);
	if (communes.size >= 500) communes.clear();
	communes.set(key, commune);
	return commune;
}
