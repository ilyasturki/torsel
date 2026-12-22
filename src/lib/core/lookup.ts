import type { Locale } from '../i18n/locale.ts';
import words from './written-words.json' with { type: 'json' };
import type { FieldType, Value } from './model.ts';
import type { Workspace } from './workspace.ts';

/** A text field's `lookup`: typing a name suggests things from outside, and the pick fills other fields. */

export const LOOKUP_PROVIDERS = ['places', 'foods', 'books', 'films'] as const;

export type LookupProvider = (typeof LOOKUP_PROVIDERS)[number];

/** What each provider can fill, with the type of field that fits it. Food values are per 100 g. */
export const LOOKUP_OUTPUTS = {
	places: { address: 'text', city: 'text', cuisine: 'choice', website: 'url' },
	foods: { kcal: 'number', protein: 'number', serving: 'number', brand: 'text', barcode: 'text' },
	books: { author: 'text', year: 'number', pages: 'number', isbn: 'text' },
	films: { year: 'number', director: 'text', genres: 'choices', minutes: 'number' }
} as const satisfies Record<LookupProvider, Record<string, FieldType>>;

const ACCEPTS: Partial<Record<FieldType, readonly FieldType[]>> = {
	text: ['text', 'longtext'],
	number: ['number', 'text'],
	choice: ['choice', 'choices', 'text'],
	choices: ['choices', 'choice', 'text'],
	url: ['url', 'text']
};

export function outputType(provider: LookupProvider, output: string): FieldType | undefined {
	return (LOOKUP_OUTPUTS[provider] as Record<string, FieldType>)[output];
}

export function outputFits(provider: LookupProvider, output: string, type: FieldType): boolean {
	const wanted = outputType(provider, output);
	return wanted !== undefined && (ACCEPTS[wanted]?.includes(type) ?? false);
}

export type LookupSpec = {
	provider: LookupProvider;
	// Places only: "lat,lon" the suggestions are preferred around.
	near: string | null;
	/** The place `near` is, as a person reads it: screens show this, never the coordinates. */
	nearName?: string;
	/** Output → id of the field it fills; an output with no target is left out. */
	map: Record<string, string>;
};

export const NEAR = /^-?\d{1,2}(\.\d{1,8})?,-?\d{1,3}(\.\d{1,8})?$/u;

export function isLookupProvider(value: unknown): value is LookupProvider {
	return (LOOKUP_PROVIDERS as readonly unknown[]).includes(value);
}

export function lookupOf(value: Value | undefined): LookupSpec | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const { provider, near, nearName, map } = value;
	if (!isLookupProvider(provider)) return null;
	const targets: Record<string, string> = {};
	if (typeof map === 'object' && map !== null && !Array.isArray(map)) {
		for (const [output, field] of Object.entries(map)) {
			if (outputType(provider, output) !== undefined && typeof field === 'string') {
				targets[output] = field;
			}
		}
	}
	return {
		provider,
		near: typeof near === 'string' && NEAR.test(near) ? near : null,
		...(typeof near === 'string' && typeof nearName === 'string' ? { nearName } : {}),
		map: targets
	};
}

/** One suggestion. `near` is a place's own "lat,lon". */
export type Found = { id: string; title: string; subtitle: string; near?: string };

/** What a picked suggestion fills: its name, and each output it knows, as text. */
export type Item = { title: string; values: Record<string, string> };

// Names a table of one language has and the other lacks.
const FRENCH = new Set(words.fr.split(' '));
const ENGLISH = new Set(words.en.split(' '));

function lean(words: string): number {
	let out = 0;
	for (const word of words.toLowerCase().split(/[^\p{L}]+/u)) {
		if (FRENCH.has(word) || /[éèêàçùîôœ]/u.test(word)) out += 1;
		else if (ENGLISH.has(word)) out -= 1;
	}
	return out;
}

/**
 * The language a table is written in, told by its names, else the one of the account's other
 * tables; null when they don't say.
 */
export function tableLanguage(ws: Workspace, tableId?: string): Locale | null {
	const tables = ws
		.everyBase()
		.flatMap((base) => ws.tables(base.id).map((table) => ({ base, table })));
	const names = (some: typeof tables) =>
		some
			.flatMap(({ base, table }) => [
				base.role === null ? base.name : '',
				table.name,
				...ws.fields(table.id).flatMap((field) => [field.name, ...field.choices.map((c) => c.name)])
			])
			.join(' ');
	const own = lean(names(tables.filter(({ table }) => table.id === tableId)));
	const told = own !== 0 ? own : lean(names(tables));
	return told === 0 ? null : told > 0 ? 'fr' : 'en';
}
