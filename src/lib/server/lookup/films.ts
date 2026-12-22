import type { Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import type { Source } from './source.ts';
import { getJson, list, record, str, urlWith, valuesOf } from './source.ts';

const API = 'https://www.wikidata.org/w/api.php';

// Film, animated film, animated feature, anime film, television film, documentary, short.
const FILMS = ['Q11424', 'Q202866', 'Q29168811', 'Q20650540', 'Q506240', 'Q93204', 'Q24862'];
const MINUTE = 'Q7727';
const HOUR = 'Q25235';

// A film's whole entry is a few hundred kilobytes.
const MAX_ENTRIES_BYTES = 8 * 1024 * 1024;

async function entities(
	ids: string[],
	props: string,
	maxBytes?: number
): Promise<Record<string, unknown>> {
	const url = urlWith(API, {
		action: 'wbgetentities',
		format: 'json',
		ids: ids.join('|'),
		props,
		languages: ['fr', 'en', 'mul'].join('|')
	});
	return record(record(await getJson(url, maxBytes)).entities);
}

function worded(value: unknown, language: Locale): string {
	const texts = record(value);
	const other = language === 'fr' ? 'en' : 'fr';
	// A name written the same everywhere is stored once, under "mul".
	return [language, 'mul', other].map((key) => str(record(texts[key]).value)).find(Boolean) ?? '';
}

/** The values an entry claims for a property, its preferred ones when it marks some. */
function claimed(entry: Record<string, unknown>, property: string): unknown[] {
	const claims = list(record(entry.claims)[property])
		.map(record)
		.filter((claim) => claim.rank !== 'deprecated');
	const preferred = claims.filter((claim) => claim.rank === 'preferred');
	return (preferred.length > 0 ? preferred : claims)
		.map((claim) => record(record(claim.mainsnak).datavalue).value)
		.filter((value) => value !== undefined);
}

function idsOf(entry: Record<string, unknown>, property: string): string[] {
	return claimed(entry, property)
		.map((value) => str(record(value).id))
		.filter(Boolean)
		.slice(0, 4);
}

/** "cinéma de science-fiction" and "science fiction film" both name the genre alone; "" for no genre. */
function genreName(name: string): string {
	// Wikidata files a film's source and setting among its genres.
	if (/^(adaptation |film based |sur )/iu.test(name)) return '';
	const bare = name
		.replace(/^(film|cinéma)( (ou|et) téléfilm)? (de |d[’']|à )?/iu, '')
		.replace(/ film$/u, '')
		.replace(/(?<!science) fiction$/u, '');
	return bare.charAt(0).toUpperCase() + bare.slice(1);
}

function yearOf(entry: Record<string, unknown>): number | undefined {
	const years = claimed(entry, 'P577')
		.map((value) => Number(/^\+(\d{4})/u.exec(str(record(value).time))?.[1]))
		.filter((year) => year > 0);
	return years.length === 0 ? undefined : Math.min(...years);
}

function minutesOf(entry: Record<string, unknown>): number | undefined {
	for (const value of claimed(entry, 'P2047')) {
		const { amount, unit } = record(value);
		const count = Number(amount);
		if (str(unit).endsWith(MINUTE)) return Math.round(count);
		if (str(unit).endsWith(HOUR)) return Math.round(count * 60);
	}
	return undefined;
}

export const films: Source = {
	id: /^Q\d{1,12}$/u,

	async search(q, { language }) {
		// The search's own keywords and operators off, then the last word read as still being typed.
		const terms = q.replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
		if (terms === '') return { found: [] };
		const kinds = FILMS.map((id) => `P31=${id}`).join('|');
		const answer = await getJson(
			urlWith(API, {
				action: 'query',
				list: 'search',
				format: 'json',
				srlimit: '5',
				srsearch: `${terms}* haswbstatement:${kinds}`
			})
		);
		const ids = list(record(record(answer).query).search)
			.map((hit) => str(record(hit).title))
			.filter((id) => films.id.test(id));
		if (ids.length === 0) return { found: [] };
		const named = await entities(ids, ['labels', 'descriptions'].join('|'));
		return {
			found: ids.flatMap((id) => {
				const entry = record(named[id]);
				const title = worded(entry.labels, language);
				return title === '' ? [] : [{ id, title, subtitle: worded(entry.descriptions, language) }];
			})
		};
	},

	async items(ids, language) {
		const found = await entities(ids, ['labels', 'claims'].join('|'), MAX_ENTRIES_BYTES);
		const named = [
			...new Set(
				ids.flatMap((id) => [
					...idsOf(record(found[id]), 'P57'),
					...idsOf(record(found[id]), 'P136')
				])
			)
		].slice(0, 50);
		const labels = named.length === 0 ? {} : await entities(named, 'labels');
		const names = (entry: Record<string, unknown>, property: string): string[] =>
			idsOf(entry, property)
				.map((id) => worded(record(labels[id]).labels, language))
				.filter(Boolean);
		const genres = (entry: Record<string, unknown>): string[] => [
			...new Set(names(entry, 'P136').map(genreName).filter(Boolean))
		];
		return ids.flatMap((id): [string, Item][] => {
			const entry = record(found[id]);
			const title = worded(entry.labels, language);
			if (title === '') return [];
			const values = valuesOf({
				year: yearOf(entry),
				director: names(entry, 'P57').join(', '),
				genres: genres(entry).join('; '),
				minutes: minutesOf(entry)
			});
			return [[id, { title, values }]];
		});
	},

	credits: () => [words.credits.wikidata]
};
