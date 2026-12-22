import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import type { Source } from './source.ts';
import { getJson, list, record, spaced, str, urlWith, valuesOf } from './source.ts';

const SEARCH = 'https://openlibrary.org/search.json';

const FIELDS = [
	'key',
	'title',
	'author_name',
	'first_publish_year',
	'number_of_pages_median',
	'editions',
	'editions.title',
	'editions.language',
	'editions.isbn',
	'editions.publisher'
].join(',');

const EDITION_LANGUAGE: Record<Locale, string> = { en: 'eng', fr: 'fre' };

// Print-on-demand copies of other people's books, with ISBNs and titles of their own.
const SELF_PUBLISHED =
	/independently published|createspace|lulu\.com|books on demand|kindle|blurb/iu;

// Three a second for a client that says who it is.
const turn = spaced(350);

function book(value: unknown, language: Locale): { found: Found; item: Item } | null {
	const work = record(value);
	const id = str(work.key).replace('/works/', '');
	// The one edition Open Library picked for the language asked, when it has one.
	const edition = record(list(record(work.editions).docs)[0]);
	const publishers = list(edition.publisher).map(str).filter(Boolean);
	const published = publishers.length > 0 && !publishers.some((name) => SELF_PUBLISHED.test(name));
	const translated = published && list(edition.language).includes(EDITION_LANGUAGE[language]);
	const title = (translated && str(edition.title)) || str(work.title);
	if (!books.id.test(id) || title === '') return null;
	const authors = list(work.author_name).map(str).filter(Boolean).slice(0, 3).join(', ');
	const isbns = translated ? list(edition.isbn).map(str) : [];
	const year = work.first_publish_year;
	return {
		found: {
			id,
			title,
			subtitle: [authors, typeof year === 'number' ? String(year) : ''].filter(Boolean).join(' · ')
		},
		item: {
			title,
			values: valuesOf({
				author: authors,
				year,
				pages: work.number_of_pages_median,
				isbn: isbns.find((isbn) => isbn.length === 13) ?? isbns[0]
			})
		}
	};
}

async function find(q: string, language: Locale) {
	await turn();
	const url = urlWith(SEARCH, { q, lang: language, limit: '6', fields: FIELDS });
	return list(record(await getJson(url)).docs)
		.map((work) => book(work, language))
		.filter((hit) => hit !== null);
}

export const books: Source = {
	id: /^OL\d{1,12}W$/u,

	async search(q, { language }) {
		const all = await find(q, language);
		return {
			found: all.map(({ found }) => found),
			known: all.map(({ found, item }) => [found.id, item])
		};
	},

	async items(ids, language) {
		const q = `key:(${ids.map((id) => `/works/${id}`).join(' OR ')})`;
		return (await find(q, language)).map(({ found, item }) => [found.id, item]);
	},

	credits: () => [words.credits.openLibrary]
};
