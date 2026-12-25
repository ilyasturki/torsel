// Addresses typed letter by letter, against the real services' answers of 25 December 2026.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { guardedFetch } from '../net/guard.ts';
import recording from './fixtures/addresses.json' with { type: 'json' };
import { resetLookups, suggest } from './index.ts';
import { fold } from './match.ts';
import { answers } from './recorded.ts';
import { matching } from './street.ts';

vi.mock('$app/env', () => ({ building: false }));
vi.mock('../net/guard.ts', () => ({ guardedFetch: vi.fn() }));

const fetched = vi.mocked(guardedFetch);
const unrecorded: string[] = [];

type Row = (string | number)[];

function french([id, name, postcode, city, lon, lat, score]: Row) {
	return {
		properties: { id, name, postcode, city, score },
		geometry: { coordinates: [lon, lat] }
	};
}

function world([osm, isStreet, housenumber, road, postcode, city, countrycode, lon, lat]: Row) {
	const [osm_type, osm_id] = [String(osm)[0], String(osm).slice(1)];
	return {
		properties: {
			osm_type,
			osm_id,
			type: isStreet === 1 ? 'street' : 'house',
			housenumber,
			street: road,
			postcode,
			city,
			countrycode,
			country: countrycode === 'FR' ? 'France' : 'Royaume-Uni'
		},
		geometry: { coordinates: [lon, lat] }
	};
}

function replayed(url: URL): unknown {
	const params = url.searchParams;
	const kept = recording.answers as Record<string, number[] | string>;
	const rows = recording.features as Row[];
	const source = url.host === 'photon.komoot.io' ? 'photon' : 'ban';
	const reverse = url.pathname.endsWith('/reverse');
	const key = reverse
		? url.search.slice(1)
		: [source, ...['q', 'limit', 'citycode', 'lat'].map((name) => params.get(name) ?? '')].join(
				'|'
			);
	const answer = kept[key];
	if (answer === undefined) {
		unrecorded.push(url.href);
		return { features: [] };
	}
	if (typeof answer === 'string') return { features: [{ properties: { citycode: answer } }] };
	return { features: answer.map((at) => (source === 'ban' ? french : world)(rows[at])) };
}

const replay: typeof guardedFetch = (url, options) => answers(replayed(url as URL))(url, options);

beforeEach(() => {
	resetLookups();
	unrecorded.length = 0;
	fetched.mockReset().mockImplementation(replay);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const offered = async (q: string, near: string | null) =>
	(await suggest('address', q, { near, language: 'fr' })).items;

const PARIS_9 = '48.877,2.337';
const SARLAT = '44.889,1.216';
const LOPERHET = '48.376,-4.326';
const LONDON = '51.507,-0.128';

type Case = [string, string | null, RegExp, RegExp, entry: string, lost?: string[]];

const CASES: Case[] = [
	['33 rue de mogador', PARIS_9, /mogador/, /75009/, '33 rue de'],
	[
		'10 rue de la chaussee d antin',
		PARIS_9,
		/chaussee d.antin/,
		/75009/,
		'10 rue d',
		// Dozens of nearer streets are "rue de …".
		['10 rue de', '10 rue de l', '10 rue de la']
	],
	['9 boulevard haussmann', PARIS_9, /boulevard haussmann/, /75009/, '9 bou'],
	['28 rue saint lazare', PARIS_9, /rue saint.lazare/, /75009/, '28 ru'],
	['42 rue des martyrs', PARIS_9, /rue des martyrs/, /75009/, '42 rue des m'],
	['5 rue cadet', PARIS_9, /rue cadet/, /75009/, '5 rue c'],
	['16 rue du faubourg montmartre', PARIS_9, /faubourg montmartre/, /75009/, '16 rue du f'],
	['33 rue de chateaudun', PARIS_9, /rue de chateaudun/, /75009/, '33 ru'],
	['8 rue de londres', PARIS_9, /rue de londres/, /75009/, '8 rue de lo'],
	['55 rue du faubourg saint honore', PARIS_9, /faubourg saint.honore/, /75008/, '55 rue du f'],
	['5 avenue anatole france', PARIS_9, /avenue anatole france/, /75007/, '5 avenue a'],
	['12 rue de rivoli', PARIS_9, /rue de rivoli/, /7500[14]/, '12 rue de ri'],
	['3 rue des consuls', SARLAT, /rue des consuls/, /24200/, '3 rue des c'],
	['kerlaouen', LOPERHET, /kerlaouen/, /29470/, 'kerl'],
	['10 downing street', LONDON, /downing street/, /londres/, '10 d'],
	['33 rue de mogador paris', null, /mogador/, /75009/, '33 rue de mog'],
	['3 rue des consuls sarlat', null, /rue des consuls/, /24200/, '3 rue des consu'],
	['kerlaouen loperhet', null, /kerlaouen/, /29470/, 'kerlaouen'],
	['10 downing street london', null, /downing street/, /londres/, '10 do']
];

it('reads « 12 bis » and « 12bis » as one number', () => {
	const at = (street: string) => [
		{ street, postcode: '75002', city: 'Paris', country: '', at: null }
	];

	expect(matching('12 bis rue de la paix', at('12bis Rue de la Paix'), null)).toHaveLength(1);
	expect(matching('12bis rue de la paix', at('12 bis Rue de la Paix'), null)).toHaveLength(1);
});

describe('an address typed letter by letter', () => {
	it.each(CASES)('%s, around %s', async (text, near, road, town, entry, lost = []) => {
		const typed = new Set(Array.from(text, (_, at) => text.slice(0, at + 1).trim()));
		let entered: string | undefined;
		const missing: string[] = [];
		for (const q of [...typed].filter((one) => one.length >= 3)) {
			const there = (await offered(q, near)).some(
				(one) => road.test(fold(one.title)) && town.test(fold(one.subtitle ?? ''))
			);
			if (there) entered ??= q;
			else if (entered !== undefined) missing.push(q);
		}

		expect({ entered, missing }).toEqual({ entered: entry, missing: lost });
		expect(unrecorded).toEqual([]);
	});

	it('offers the streets around the rows for half a word', async () => {
		const items = await offered('33 ru de', PARIS_9);

		expect(items.slice(0, 7).map((one) => one.subtitle)).toEqual(Array(7).fill('75009 Paris'));
		expect(unrecorded).toEqual([]);
	});

	it('still offers the French streets without OpenStreetMap or the commune', async () => {
		fetched.mockImplementation(async (url, options) => {
			const { host, pathname } = url as URL;
			return host === 'photon.komoot.io' || pathname.endsWith('/reverse')
				? answers({}, 503)(url, options)
				: replay(url, options);
		});

		// A point no test has asked the commune of yet, at the recorded one's answers.
		const items = await offered('33 rue de chateaudun', '48.877,2.337');

		expect(items[0]).toMatchObject({ title: '33 Rue de Châteaudun', subtitle: '75009 Paris' });
	});
});
