import { domainToUnicode } from 'node:url';

import type { FieldDef, Rec } from '../../core/model.ts';
import type { Workspace } from '../../core/workspace.ts';

/** `doubt` goes to the model; `ask` never does: only the person can let such an address through. */
export type Weighed = 'safe' | 'doubt' | 'ask';

type Known = { site: string; at: RegExp; asks?: (params: URLSearchParams) => boolean };

const reads = (params: URLSearchParams): boolean =>
	params.has('action') &&
	params.getAll('action').every((one) => /^(?:query|opensearch|wbsearchentities)$/u.test(one));

// Everything of the tables but a secret goes there unasked: list only what tells nobody outside the site which
// addresses were called. That rules out public counts per page or file, redirects to a page or a site that has
// some, and pages, files or sheets a stranger owns.
export const KNOWN: Known[] = [
	{ site: 'wikipedia', at: /^[a-z-]+\.wikipedia\.org\/w\/api\.php$/u, asks: reads },
	{ site: 'wiktionary', at: /^[a-z-]+\.wiktionary\.org\/w\/api\.php$/u, asks: reads },
	{ site: 'wikidata', at: /^www\.wikidata\.org\/w\/api\.php$/u, asks: reads },
	{ site: 'wikimediacommons', at: /^commons\.wikimedia\.org\/w\/api\.php$/u, asks: reads },
	{ site: 'tmdb', at: /^(?:image\.tmdb\.org\/t\/p\/|www\.themoviedb\.org\/search(?:\/|$))/u },
	{ site: 'tmdb', at: /^api\.themoviedb\.org\/3\/search\//u },
	{ site: 'imdb', at: /^(?:www\.imdb\.com\/find\/?$|v[23]\.sg\.media-imdb\.com\/suggestion\/)/u },
	{ site: 'amazon', at: /^m\.media-amazon\.com\/images\/[MI]\//u },
	{ site: 'openlibrary', at: /^openlibrary\.org\/(?:search\.json|api\/books)$/u },
	{ site: 'letterboxd', at: /^a\.ltrbxd\.com\/resized\//u },
	{
		site: 'openfoodfacts',
		at: /^(?:images\.openfoodfacts\.org\/images\/products\/|search\.openfoodfacts\.org\/search$)/u
	},
	{
		site: 'openfoodfacts',
		at: /^world\.openfoodfacts\.org\/cgi\/search\.pl$/u,
		// Without it a barcode leads to the product's page, whose scans are public.
		asks: (params) => params.get('json') === '1'
	},
	{ site: 'musicbrainz', at: /^musicbrainz\.org\/ws\/2\//u },
	{ site: 'spotify', at: /^i\.scdn\.co\/image\//u },
	{ site: 'apple', at: /^is\d-ssl\.mzstatic\.com\/image\//u },
	{ site: 'youtube', at: /^i\.ytimg\.com\/vi(?:_webp)?\//u },
	{
		site: 'igdb',
		at: /^images\.igdb\.com\/igdb\/image\/upload\/t_\w+\/\w+\.(?:jpg|png|webp)$/u
	},
	{ site: 'github', at: /^api\.github\.com\/search\//u },
	{ site: 'mdn', at: /^developer\.mozilla\.org\/(?:[\w-]+\/docs\/|api\/v1\/search$)/u },
	{ site: 'datagouvfr', at: /^www\.data\.gouv\.fr\/api\/1\/datasets\/$/u }
];

/** What the models that write addresses are told of them. */
export const MAY_SEND = `Something from the person's tables (a title, a name, a number, a date) may go in an address without asking only to search a known site for what they asked, no more of it than the search needs: https://fr.wikipedia.org/w/api.php?action=query&list=search&srsearch=… (any language), https://www.wikidata.org/w/api.php?action=wbsearchentities&search=…, https://www.themoviedb.org/search?query=…, https://openlibrary.org/search.json?q=…, https://search.openfoodfacts.org/search?q=…, https://musicbrainz.org/ws/2/artist?query=…. Other pages of these sites are checked like any site's. A password, a key, a sign-in or the private part of a link never goes in an address, and on any other site nothing from their tables does, unless they ask for it themselves.`;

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
const INDEXED = 7;

// Both read on words folded and joined by spaces. Alone, "secret" or "pin" is a column's name but also a title's word.
const PASSWORD_NAME =
	/\b(?:mots? de passes?|mdp|pass ?words?|passwd|pwd|pass ?phrases?|pass ?codes?|digicodes?|codes? (?:pin|secret|wi ?fi|d acces|d entree|(?:de |du |de la |de l )?(?:porte|portail|portillon|alarme|immeuble|garage|coffre|cadenas))|(?:door|gate|alarm|entry|access|garage|lock|safe) codes?|(?:recovery|seed) (?:phrases?|codes?)|cles? (?:d )?(?:api|acces|wi ?fi|secrete|privee|licence)|(?:api|access|private|secret|licen[cs]e|recovery) ?keys?)\b/u;
const SECRET_NAME =
	/\b(?:pin|tokens?|jetons?|secrets?|cvv|cvc|identifiants? de connexion|logins?|nom d utilisateur|user ?names?|wi ?fi)\b|^(?:codes?|cles?|keys?|seeds?)$/u;
const LOGIN_NAME = /^(?:identifiant|user|utilisateur|pseudo|e ?mail|courriel|compte|account)\b/u;
const SECRET_SAID =
	/\b(?:mots? de passe|mdp|password|passwd|pwd|passphrase|passcode|digicode|code (?:pin|secret|wi-?fi)|pin|cle (?:api|d.api|secrete|wi-?fi)|(?:api|access|secret)[ _-]?key|token|identifiant de connexion|login)(?:[^\S\n]+[\p{L}\p{N}’'-]+){0,4}?[^\S\n]*([:=]|\best\b|\bis\b)\s*["'«“]?\s*([^\s"'»”,;]+)/giu;
// Said with nothing between: only a value with a digit counts.
const SECRET_BESIDE =
	/\b(?:mots? de passe|mdp|password|passwd|pwd|passphrase|passcode|digicode|wi-?fi|cle|codes?(?! (?:postal|barre))(?: (?:d.|de |du |de la |de l.)?\p{L}+)?|pin|(?:door|gate|alarm) code)(?:\s*[:=]\s*|\s+)["'«“]?\s*([^\s"'»”,;]*\d[^\s"'»”,;]*)/giu;
const KEY_PARAM =
	/^(?:key|(?:api|app|access|auth|secret|private|subscription)key|(?:access|auth|api|refresh|id|session)?token|auth|authorization|bearer|password|passwd|pwd|pass|mdp|motdepasse|secret|clientsecret|session|sessionid|sid)$/u;
const ISSUED_KEY =
	/\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_][\w-]{8,}|\b(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-)[\w-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{8,}\.eyJ[\w-]{8,}/gu;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (text: string): string[] => fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether it reads as drawn at random: letters and digits keep taking turns, which no title does. */
function isRandom(token: string): boolean {
	return (
		token.replace(/[-_]/gu, '').length >= MIN_SECRET &&
		token
			.split(/[-_]/u)
			.some((part) => (part.match(/\d(?=\p{L})|\p{L}(?=\d)|\p{Ll}(?=\p{Lu})/gu)?.length ?? 0) >= 3)
	);
}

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
	/** Passwords, keys, sign-ins and the private part of links by their first characters, with the sites that gave them. */
	secrets: Map<string, Map<string, Set<string>>>;
};

function holdSecret(held: Held, value: string, host?: string): void {
	const said = wordsOf(value).join('');
	if (said.length < 3) return;
	const start = said.slice(0, INDEXED);
	const alike = held.secrets.get(start) ?? new Map<string, Set<string>>();
	const hosts = alike.get(said) ?? new Set();
	alike.set(said, host === undefined ? hosts : hosts.add(host));
	held.secrets.set(start, alike);
}

const isKeyParam = (name: string): boolean => KEY_PARAM.test(wordsOf(name).join(''));

function holdLink(held: Held, link: string): void {
	const url = URL.parse(link);
	if (url === null) return;
	const inside = unescaped(url.pathname + url.search + url.hash);
	for (const [token] of inside.matchAll(/[\w-]+/gu)) {
		if (isRandom(token)) holdSecret(held, token, url.host);
	}
	for (const word of wordsOf(inside)) {
		if (word.length >= MIN_SECRET) holdSecret(held, word, url.host);
	}
	for (const [name, value] of url.searchParams) {
		if (isKeyParam(name)) holdSecret(held, value, url.host);
	}
	for (const part of [url.username, url.password]) holdSecret(held, unescaped(part), url.host);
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
	const unaccented = text.normalize('NFKD').replace(/\p{M}/gu, '');
	for (const [, link, said] of unaccented.matchAll(SECRET_SAID)) {
		// "The password is lost" gives none.
		if (/[:=]/u.test(link) || /\d/u.test(said)) holdSecret(held, said);
	}
	for (const [, said] of unaccented.matchAll(SECRET_BESIDE)) holdSecret(held, said);
	for (const [key] of text.matchAll(ISSUED_KEY)) holdSecret(held, key);
	for (const token of text.split(/[^\w.-]+/u)) {
		const file = /\.(?:jpe?g|png|webp|gif|svg|avif|pdf)$/iu.test(token);
		if (!file && !UUID.test(token) && isRandom(token)) holdSecret(held, token);
	}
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

/** The cells a column's name, or a label beside them, calls a password, a key or a sign-in. */
function holdSecretCells(held: Held, fields: FieldDef[], rows: Rec[]): void {
	const named = fields.map(({ id, name }) => ({ id, name: wordsOf(name).join(' ') }));
	const secret = new Set(
		named
			.filter(({ name }) => PASSWORD_NAME.test(name) || SECRET_NAME.test(name))
			.map(({ id }) => id)
	);
	if (secret.size > 0) {
		for (const { id, name } of named) if (LOGIN_NAME.test(name)) secret.add(id);
	}
	for (const { data } of rows) {
		const labelled = Object.entries(data).find(([, value]) => {
			const words = typeof value === 'string' && value.length < 60 ? wordsOf(value) : [];
			return words.length <= RUN && PASSWORD_NAME.test(words.join(' '));
		})?.[0];
		for (const [id, value] of Object.entries(data)) {
			if (typeof value !== 'string' && typeof value !== 'number') continue;
			const said = String(value).trim();
			const beside =
				labelled !== undefined &&
				id !== labelled &&
				/^\S{4,}$/u.test(said) &&
				/[^\p{L}]/u.test(said) &&
				!/^\d{4}-\d{2}-\d{2}/u.test(said) &&
				!/^https?:/iu.test(said);
			if (secret.has(id) || beside) holdSecret(held, said);
		}
	}
}

/** `email` signs the account in, and `links` are those its linked tables read. */
export function heldBy(ws: Workspace, email?: string, links: string[] = []): Held {
	const held: Held = {
		keys: new Set(),
		links: new Map(),
		spread: new Map(),
		words: new Set(),
		dates: new Set(),
		decimals: new Set(),
		numbers: new Set(),
		secrets: new Map()
	};
	if (email !== undefined) holdSecret(held, email);
	for (const link of links) holdLink(held, link);
	const texts = new Set<string>(email === undefined ? [] : [email]);
	const numbers = new Set<number>();
	for (const base of ws.everyBase()) {
		for (const table of ws.tables(base.id)) {
			const rows = ws.rows(table.id);
			holdSecretCells(held, ws.fields(table.id), rows);
			for (const { data } of rows) {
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

function saysSecret(held: Held, text: string, host: string): boolean {
	const words = wordsOf(text);
	const whole = words.join('');
	for (let at = 0; at + INDEXED <= whole.length; at += 1) {
		for (const [said, from] of held.secrets.get(whole.slice(at, at + INDEXED)) ?? []) {
			if (whole.startsWith(said, at) && !from.has(host)) return true;
		}
	}
	// A short one is too often part of a longer word.
	for (let from = 0; from < words.length; from += 1) {
		let run = '';
		for (let to = from; to < words.length && run.length < INDEXED; to += 1) {
			run += words[to];
			if (held.secrets.get(run)?.get(run)?.has(host) === false) return true;
		}
	}
	return false;
}

function carriesKey(held: Held, params: string[][], host: string): boolean {
	return params.some(([name, value]) => {
		const said = wordsOf(value).join('');
		const own = held.secrets.get(said.slice(0, INDEXED))?.get(said)?.has(host) === true;
		return said !== '' && isKeyParam(name) && !own;
	});
}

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

function isKnown(url: URL): boolean {
	if (url.protocol !== 'https:' || url.port !== '') return false;
	// An escaped slash or dot could lead out of the path once the site reads it.
	if (/%(?:2[ef5]|5c)/iu.test(url.pathname)) return false;
	return KNOWN.some(
		({ at, asks }) => at.test(url.hostname + url.pathname) && (asks?.(url.searchParams) ?? true)
	);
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
	const turned = [[...said].reverse().join(''), rot13(said)];
	if (
		carriesKey(held, params, url.host) ||
		plain.some((form) => form.search(ISSUED_KEY) !== -1) ||
		[...plain, ...turned].some((form) => saysSecret(held, form, url.host))
	) {
		return 'ask';
	}

	// Whoever planted it could read there what the site passes on.
	const nested = [`${path}${unescaped(url.search)}`, ...hidden].some((form) =>
		/:\/\/|\/\/\w|www\.|[?&=][\w-]+(?:\.[\w-]+)+\//iu.test(form)
	);
	if (isKnown(url) && !nested) return 'safe';

	if (plain.some((form) => saysWords(held, form, url.host) || saysNumbers(held, form)))
		return 'ask';
	// Turned around, a short word is too often another one.
	if (turned.some((form) => saysWords(held, form, url.host, 5))) return 'ask';

	const segments = path.split('/').filter((segment) => segment !== '');
	// Several words in a path are a title more often than a leak: the model tells.
	const alone = [below, ...params.flat(), ...segments.filter((one) => wordsOf(one).length <= 2)];
	if (alone.some((part) => wordsOf(part).some((word) => held.words.has(word)))) return 'ask';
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
