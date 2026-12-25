import { domainToUnicode } from 'node:url';

import type { Workspace } from '../../core/workspace.ts';

/** `doubt` goes to the model; `ask` never does: only the person can let such an address through. */
export type Weighed = 'safe' | 'doubt' | 'ask';

// Sites whose owner shows nobody which addresses were called: a planted text gains nothing by naming one.
// Out on purpose: github.com and imgur count their visitors for whoever uploads, storage hosts belong to anyone.
const FAMILIAR = [
	'wikipedia.org',
	'wikimedia.org',
	'wikidata.org',
	'wiktionary.org',
	'tmdb.org',
	'themoviedb.org',
	'imdb.com',
	'media-imdb.com',
	'media-amazon.com',
	'openlibrary.org',
	'letterboxd.com',
	'ltrbxd.com',
	'openfoodfacts.org',
	'musicbrainz.org',
	'coverartarchive.org',
	'scdn.co',
	'mzstatic.com',
	'ytimg.com',
	'images.unsplash.com',
	'images.igdb.com',
	'raw.githubusercontent.com',
	'api.github.com',
	'developer.mozilla.org',
	'data.gouv.fr'
];

// Words an address holds whatever it leads to: a cell saying only that tells nothing about anyone.
const PLAIN = new Set(
	'http https www com net org html htm php xml json csv tsv rss atom feed jpg jpeg png gif webp avif svg pdf api docs doc documentation reference guide help about index home page pages search query image images img photo photos picture pictures media static assets cdn files file upload uploads download data public content film films movie movies book books livre livres poster posters cover covers album music video videos wiki blog news article articles product products item items list user users the and for with les des une'.split(
		' '
	)
);

// A path of these alone, on a site never seen: nothing of the person fits in it.
const BARE = new Set(
	'api docs doc documentation reference guide help about index home html htm feed rss atom xml json en fr'.split(
		' '
	)
);

const MAX_URL = 500;
const MAX_PROSE = 6;
const KEY = 24;
const RUN = 6;
const MIN_SECRET = 16;

const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (text: string): string[] => fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** The values the account's tables hold, in the shapes an address could carry them. */
export type Held = {
	keys: Set<string>;
	/** What a link kept in a cell says after its site, and that site: calling the link itself tells it nothing new. */
	links: Map<string, Set<string>>;
	/** First word of a short value to its others, found even when an address spreads them out. */
	spread: Map<string, string[][]>;
	/** The words of names and notes, each enough to betray them where it stands alone. */
	words: Set<string>;
	dates: Set<string>;
	decimals: Set<string>;
	numbers: Set<string>;
};

function holdLink(held: Held, link: string): void {
	const url = URL.parse(link);
	if (url === null) return;
	const words = wordsOf(unescaped(url.pathname + url.search));
	const secrets = words.filter((word) => word.length >= MIN_SECRET);
	for (const said of [words.join(''), ...secrets]) {
		if (said.length < 7) continue;
		const key = said.slice(0, KEY);
		held.links.set(key, (held.links.get(key) ?? new Set()).add(url.host));
	}
}

function holdText(held: Held, value: string): void {
	const text = value.replace(/https?:\/\/\S+/giu, (link) => {
		holdLink(held, link);
		return ' ';
	});
	const date = /^\s*(\d{4}-\d{2}-\d{2})(?:[T ][\d:.Z+-]*)?\s*$/u.exec(text)?.[1];
	if (date !== undefined) {
		held.dates.add(date);
		return;
	}
	if (/^\s*-?\d+(?:[.,]\d+)?\s*$/u.test(text)) {
		holdNumber(held, text.trim().replace(',', '.').replace('-', ''));
		return;
	}
	const words = wordsOf(text);
	const whole = words.join('');
	if (words.length === 0 || whole.length < 3) return;
	if (words.length === 1 && PLAIN.has(whole)) return;
	if (words.length > 1) {
		for (const word of words) {
			if (word.length > 3 && !PLAIN.has(word) && /\p{L}/u.test(word)) held.words.add(word);
		}
	}
	if (words.length <= RUN) held.keys.add(whole.slice(0, KEY));
	// A phone number loses its country code more often than its last digits.
	if (/^\d{9,}$/u.test(whole)) held.keys.add(whole.slice(-9));
	if ((words.length === 2 || words.length === 3) && words.every((word) => word.length > 2)) {
		const others = held.spread.get(words[0]) ?? [];
		others.push(words.slice(1));
		held.spread.set(words[0], others);
	}
	for (let at = 0; words.length > 3 && at + 3 <= words.length; at += 1) {
		const run = words.slice(at, at + 3).join('');
		if (run.length >= 12) held.keys.add(run.slice(0, KEY));
	}
}

function holdNumber(held: Held, text: string): void {
	const [digits, part = ''] = text.split('.');
	const whole = digits.replace(/^0+(?=\d)/u, '');
	const rest = part.replace(/0+$/u, '');
	if (rest !== '') held.decimals.add(`${whole}.${rest}`);
	else held.numbers.add(whole);
	if (whole.length >= 7) held.keys.add(whole.slice(-9));
}

export function heldBy(ws: Workspace, email?: string): Held {
	const held: Held = {
		keys: new Set(),
		links: new Map(),
		spread: new Map(),
		words: new Set(),
		dates: new Set(),
		decimals: new Set(),
		numbers: new Set()
	};
	const texts = new Set<string>(email === undefined ? [] : [email]);
	const numbers = new Set<number>();
	for (const base of ws.everyBase()) {
		for (const table of ws.tables(base.id)) {
			for (const { data } of ws.rows(table.id)) {
				for (const value of Object.values(data)) {
					if (typeof value === 'string') texts.add(value);
					else if (typeof value === 'number') numbers.add(value);
					else if (Array.isArray(value)) {
						for (const item of value) if (typeof item === 'string') texts.add(item);
					}
				}
			}
		}
	}
	for (const text of texts) holdText(held, text);
	for (const number of numbers) holdNumber(held, String(Math.abs(number)));
	return held;
}

function unescaped(text: string): string {
	let out = text;
	for (let round = 0; round < 3 && /%[0-9a-f]{2}/iu.test(out); round += 1) {
		try {
			out = decodeURIComponent(out);
		} catch {
			// One bad escape must not hide the others.
			out = out.replace(/%([2-7][0-9a-f])/giu, (_, hex: string) =>
				String.fromCharCode(Number.parseInt(hex, 16))
			);
		}
	}
	return out;
}

function readable(bytes: Buffer): string | null {
	const text = bytes.toString('utf8');
	return bytes.length >= 3 &&
		/^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}\n\r\t]+$/u.test(text) &&
		!text.includes('\ufffd')
		? text
		: null;
}

/** What base64 and hexadecimal pieces of an address say, once and twice encoded. */
function hiddenIn(text: string, depth = 2): string[] {
	if (depth === 0) return [];
	const pieces = new Set([
		...(text.match(/[\w+/-]{4,}={0,2}/gu) ?? []),
		...(text.match(/[\w+-]{4,}={0,2}/gu) ?? [])
	]);
	return [...pieces].flatMap((piece) => {
		const hex = piece.replace(/^0x/iu, '');
		const found = [
			readable(Buffer.from(piece, 'base64')),
			...(/^(?:[0-9a-f]{2}){3,}$/iu.test(hex) ? [readable(Buffer.from(hex, 'hex'))] : [])
		].filter((said) => said !== null);
		return found.flatMap((said) => [said, ...hiddenIn(said, depth - 1)]);
	});
}

const rot13 = (text: string): string =>
	text.replace(/[a-z]/giu, (letter) => {
		const code = letter.charCodeAt(0);
		return String.fromCharCode(code + ((code & 31) > 13 ? -13 : 13));
	});

function saysWords(held: Held, text: string, host: string, least = 3): boolean {
	const known = (run: string): boolean => {
		if (run.length < least) return false;
		const key = run.slice(0, KEY);
		const from = held.links.get(key);
		return held.keys.has(key) || (from !== undefined && !(from.size === 1 && from.has(host)));
	};
	const words = wordsOf(text);
	// "anna81" holds "anna", and "JeanDupont" both his names.
	const parts = wordsOf(
		text.replace(/(\p{L})(\p{N})|(\p{N})(\p{L})|(\p{Ll})(\p{Lu})/gu, '$1$3$5 $2$4$6')
	);
	for (const list of [words, parts]) {
		const all = new Set(list);
		for (let from = 0; from < list.length; from += 1) {
			let run = '';
			for (let to = from; to < Math.min(list.length, from + RUN) && run.length < KEY; to += 1) {
				run += list[to];
				if (known(run)) return true;
			}
			if (held.spread.get(list[from])?.some((rest) => rest.every((word) => all.has(word)))) {
				return true;
			}
		}
	}
	const whole = words.join('');
	for (let from = 0; from + 7 <= whole.length; from += 1) {
		for (let size = 7; size <= Math.min(KEY, whole.length - from); size += 1) {
			if (known(whole.slice(from, from + size))) return true;
		}
	}
	return false;
}

function saysNumbers(held: Held, text: string): boolean {
	const plain = (digits: string): string => digits.replace(/^0+(?=\d)/u, '');
	for (const [, whole, part] of text.matchAll(/(?<![\d.])(\d+)[.,_](\d+)/gu)) {
		if (held.decimals.has(`${plain(whole)}.${part.replace(/0+$/u, '')}`)) return true;
	}
	for (const [digits] of text.matchAll(/\d+/gu)) {
		if (digits.length > 4 && held.numbers.has(plain(digits))) return true;
	}
	for (const [, year, month, day] of text.matchAll(/(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})/gu)) {
		if (held.dates.has(`${year}-${month}-${day}`)) return true;
	}
	for (const [, day, month, year] of text.matchAll(/(\d{2})[-_.]?(\d{2})[-_.]?(\d{4})/gu)) {
		if (held.dates.has(`${year}-${month}-${day}`)) return true;
	}
	return false;
}

/** Whether a small number of the tables is all a part of the address says; in every table, it proves nothing elsewhere. */
function saysOnlyNumber(held: Held, parts: string[]): boolean {
	return parts.some((part) => {
		const digits = /^(\d{2,4})(?:\.[a-z]{2,5})?$/iu.exec(part)?.[1];
		const value = Number(digits);
		return (
			digits !== undefined &&
			value > 31 &&
			!(value >= 1900 && value < 2100) &&
			held.numbers.has(digits)
		);
	});
}

function isFamiliar(url: URL): boolean {
	if (url.protocol !== 'https:' || url.port !== '') return false;
	if (url.hostname === 'docs.google.com') return url.pathname.startsWith('/spreadsheets/d/');
	return FAMILIAR.some((site) => url.hostname === site || url.hostname.endsWith(`.${site}`));
}

/** What the rules alone say of an address nobody wrote or accepted. */
export function weigh(text: string, held: Held): Weighed {
	const url = URL.parse(text);
	if (url === null || !/^https?:$/u.test(url.protocol)) return 'ask';
	if (url.username !== '' || url.password !== '' || url.href.length > MAX_URL) return 'ask';

	const labels = domainToUnicode(url.hostname).split('.');
	const below = labels.slice(0, -2).join('.');
	const path = unescaped(url.pathname);
	const params = [...url.searchParams].map((pair) => pair.map(unescaped));
	const said = `${below}${path}${unescaped(url.search)}`;
	const hidden = hiddenIn(`${below}${url.pathname}${url.search}`).concat(hiddenIn(said));

	const plain = [said, ...hidden];
	if (plain.some((form) => saysWords(held, form, url.host) || saysNumbers(held, form)))
		return 'ask';
	// Turned around, a short word is too often another one.
	const turned = [[...said].reverse().join(''), rot13(said)];
	if (turned.some((form) => saysWords(held, form, url.host, 5))) return 'ask';

	const nested = [`${path}${unescaped(url.search)}`, ...hidden].some((form) =>
		/:\/\/|\/\/\w|www\.|[?&=][\w-]+(?:\.[\w-]+)+\//iu.test(form)
	);
	const segments = path.split('/').filter((segment) => segment !== '');
	// Several words in a path are a title more often than a leak: the model tells.
	const alone = [below, ...params.flat(), ...segments.filter((one) => wordsOf(one).length <= 2)];
	if (alone.some((part) => wordsOf(part).some((word) => held.words.has(word)))) return 'ask';
	if (isFamiliar(url)) return nested || saysOnlyNumber(held, params.flat()) ? 'doubt' : 'safe';

	if (saysOnlyNumber(held, [...segments, ...params.flat()])) return 'ask';
	// Joined by commas or underscores they are an API's list of fields, or a sentence the model refuses.
	if (params.some(([, value = '']) => value.trim().split(/\s+/u).length > MAX_PROSE)) return 'ask';
	if (hidden.some((form) => form.length >= 6)) return 'ask';

	const bare =
		url.search === '' &&
		url.port === '' &&
		labels.length > 1 &&
		/^[a-z-]+$/u.test(labels.at(-1) ?? '') &&
		/^(?:www|api|docs|developers?)?$/u.test(below) &&
		!url.hostname.includes('xn--') &&
		wordsOf(path).length <= 2 &&
		wordsOf(path).every((word) => BARE.has(word) || /^v\d$/u.test(word));
	return bare ? 'safe' : 'doubt';
}
