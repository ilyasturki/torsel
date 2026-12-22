import { LOCALES, type Locale } from '../../i18n/locale.ts';
import table from './ciqual.json' with { type: 'json' };
import everyday from './everyday.json' with { type: 'json' };

/** A generic food of the Ciqual table, per 100 g. */
export type Food = { code: number; name: string; kcal: number | null; protein: number | null };

type Row = [number, string, string, number | null, number | null];

const STOPWORDS = new Set([
	'de',
	'du',
	'des',
	'd',
	'au',
	'aux',
	'a',
	'la',
	'le',
	'les',
	'l',
	'et',
	'en',
	'of',
	'the',
	'and',
	'with',
	'in'
]);

// Words that say how a food was prepared or measured, not which food it is.
const NEUTRAL = [
	'cru',
	'crue',
	'cuit',
	'cuite',
	'bouilli',
	'bouillie',
	'eau',
	'sans',
	'sel',
	'ajoute',
	'peau',
	'pulpe',
	'chair',
	'entier',
	'aliment',
	'preemballe',
	'artisanal',
	'appertise',
	'egoutte',
	'raw',
	'cooked',
	'boiled',
	'water',
	'without',
	'skin',
	'flesh',
	'added',
	'salt'
];

// The plain one among a food's variants: white rice, a natural yogurt, the average of a kind.
const PLAIN = ['blanc', 'blanche', 'nature', 'moyen', 'white', 'plain', 'average'];

// What people say for what the table calls otherwise: "blanc de poulet" is a breast fillet.
const SAID: [RegExp, string][] = [[/\bblancs? de (poulet|dinde|volaille)/u, 'filet de $1']];

// Everyday foods whose plain entry the table's wording buries: "pâtes" folds like "pâté", "baguette" heads only sandwiches.
const EVERYDAY: Record<string, number[]> = everyday;

export function fold(text: string): string {
	return text
		.toLowerCase()
		.replaceAll('œ', 'oe')
		.replaceAll('æ', 'ae')
		.normalize('NFD')
		.replace(/\p{M}/gu, '');
}

/** Plural and feminine endings off, so "lentilles cuites" reads "lentille, cuit". */
function stem(word: string): string {
	let out = word.length > 3 ? word.replace(/[sx]$/u, '') : word;
	if (out.length > 3) out = out.replace(/e$/u, '');
	return out;
}

function words(text: string): string[] {
	return fold(text)
		.split(/[^a-z0-9]+/u)
		.filter((word) => word !== '' && !STOPWORDS.has(word))
		.map(stem);
}

const neutral = new Set(NEUTRAL.map(stem));
const plain = new Set(PLAIN.map(stem));

type Entry = { food: Food; all: string[]; head: string[] };

const indexes = new Map<Locale, Entry[]>();

function index(language: Locale): Entry[] {
	let entries = indexes.get(language);
	if (entries === undefined) {
		entries = (table as Row[]).map(([code, fr, english, kcal, protein]) => {
			const name = language === 'fr' ? fr : english || fr;
			return {
				food: { code, name, kcal, protein },
				all: words(name),
				head: words(name.split(',')[0])
			};
		});
		indexes.set(language, entries);
	}
	return entries;
}

/** How far from the plain food asked for, smaller being closer; null when a word is missing. */
function distance(entry: Entry, asked: string[]): number | null {
	const used = new Set<string>();
	let score = 0;
	for (const [at, word] of asked.entries()) {
		// The last word may still be being typed.
		const typing = at === asked.length - 1 && word.length >= 3;
		let match = entry.all.find((candidate) => candidate === word);
		if (match === undefined && typing) {
			match = entry.all.find((candidate) => candidate.startsWith(word));
			// "lait" is milk before it is lettuce.
			if (match !== undefined) score += 1.5;
		}
		if (match === undefined) return null;
		used.add(match);
	}
	for (const word of new Set(entry.all)) {
		if (!used.has(word) && !neutral.has(word)) score += plain.has(word) ? 0.5 : 1;
	}
	// "Banane, …" before "Chips de banane"; then the name whose first part says it all.
	if (!asked.some((word) => entry.all[0]?.startsWith(word))) score += 1;
	const inHead = [...used].filter((word) => entry.head.includes(word)).length;
	score += 0.5 * (1 - inHead / Math.max(1, used.size));
	if (entry.all.includes('cru')) score -= 0.05;
	return score;
}

/** The generic foods matching `q` in either language, the plain one first, named in `language`. */
export function matchFoods(q: string, language: Locale, limit = 5): Food[] {
	const typed = fold(q).trim().replace(/\s+/gu, ' ');
	const variants = [typed, ...SAID.map(([said, meant]) => typed.replace(said, meant))];
	const asked = [...new Set(variants)].map(words).filter((list) => list.length > 0);
	const everyday = EVERYDAY[typed] ?? [];
	const scores = new Map<number, number>(everyday.map((code, at) => [code, at - everyday.length]));
	for (const searched of LOCALES) {
		for (const entry of index(searched)) {
			const found = asked.map((list) => distance(entry, list)).filter((score) => score !== null);
			if (found.length === 0) continue;
			// A tie goes to the language asked for.
			const score = Math.min(...found) + (searched === language ? 0 : 0.25);
			const { code } = entry.food;
			scores.set(code, Math.min(score, scores.get(code) ?? Infinity));
		}
	}
	return [...scores]
		.map(([code, score]) => ({ food: foodByCode(code, language) as Food, score }))
		.sort((a, b) => a.score - b.score || a.food.name.length - b.food.name.length)
		.slice(0, limit)
		.map(({ food }) => food);
}

let byCode: Map<number, Row> | undefined;

export function foodByCode(code: number, language: Locale): Food | undefined {
	byCode ??= new Map((table as Row[]).map((row) => [row[0], row]));
	const row = byCode.get(code);
	if (row === undefined) return undefined;
	const [, fr, english, kcal, protein] = row;
	return { code, name: language === 'fr' ? fr : english || fr, kcal, protein };
}
