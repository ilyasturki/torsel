import type { Locale } from '../i18n/locale.ts';
import words from './written-words.json' with { type: 'json' };
import called from './lookup-fields.json' with { type: 'json' };
import type { FieldDef, FieldType, Rec, Value } from './model.ts';
import type { Workspace } from './workspace.ts';

/** A text field's `lookup`: typing a name suggests things from outside, and the pick fills other fields. */

export const LOOKUP_PROVIDERS = ['places', 'address', 'foods', 'books', 'films'] as const;

export type LookupProvider = (typeof LOOKUP_PROVIDERS)[number];

/** A service the account connected itself: its outputs and their types live with it on the server. */
export type ConnectorId = `c_${string}`;

export type ProviderId = LookupProvider | ConnectorId;

export function isConnector(value: unknown): value is ConnectorId {
	return typeof value === 'string' && /^c_[a-z0-9]{8,32}$/u.test(value);
}

/** What each provider can fill, with the type of field that fits it. Food values are per 100 g. */
export const LOOKUP_OUTPUTS = {
	places: { address: 'text', city: 'text', cuisine: 'choice', website: 'url' },
	address: { postcode: 'text', city: 'text' },
	foods: { kcal: 'number', protein: 'number', serving: 'number', brand: 'text', barcode: 'text' },
	books: { author: 'text', year: 'number', pages: 'number', isbn: 'text' },
	films: { year: 'number', director: 'text', genres: 'choices', minutes: 'number' }
} as const satisfies Record<LookupProvider, Record<string, FieldType>>;

const ACCEPTS: Partial<Record<FieldType, readonly FieldType[]>> = {
	text: ['text', 'longtext'],
	date: ['date', 'datetime', 'text'],
	number: ['number', 'text'],
	choice: ['choice', 'choices', 'text'],
	choices: ['choices', 'choice', 'text'],
	url: ['url', 'text']
};

export function outputType(provider: LookupProvider, output: string): FieldType | undefined {
	return (LOOKUP_OUTPUTS[provider] as Record<string, FieldType>)[output];
}

/** Whether a field of `type` can take a value that is a `wanted`. */
export function fits(wanted: FieldType | undefined, type: FieldType): boolean {
	return wanted !== undefined && (ACCEPTS[wanted]?.includes(type) ?? false);
}

export function outputFits(provider: LookupProvider, output: string, type: FieldType): boolean {
	return fits(outputType(provider, output), type);
}

export type LookupSpec = {
	provider: ProviderId;
	// Places and addresses only: "lat,lon" the suggestions are preferred around.
	near: string | null;
	/** The place `near` is, as a person reads it: screens show this, never the coordinates. */
	nearName?: string;
	/** Output → id of the field it fills; an output with no target is left out. */
	map: Record<string, string>;
};

// What a person's turning suggestions off stores: null there would let a name bring them back.
export const NO_LOOKUP = { provider: 'none' };

/** A switch-off once stored as `null`, rewritten; undefined for any other record. */
export function storedOff(rec: Rec): Rec | undefined {
	const clock = rec.clocks.lookup;
	if (rec.kind !== 'field' || rec.data.lookup !== null || clock === undefined) return undefined;
	// The server's migration stamps the same, so its copy and a device's agree.
	const next = `${clock.slice(0, 14)}.zzzzzzzz-off`;
	return {
		...rec,
		data: { ...rec.data, lookup: NO_LOOKUP },
		clocks: { ...rec.clocks, lookup: next }
	};
}

export const NEAR = /^-?\d{1,2}(\.\d{1,8})?,-?\d{1,3}(\.\d{1,8})?$/u;

export function isLookupProvider(value: unknown): value is LookupProvider {
	return (LOOKUP_PROVIDERS as readonly unknown[]).includes(value);
}

export function lookupOf(value: Value | undefined): LookupSpec | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const { provider, near, nearName, map } = value;
	if (!isLookupProvider(provider) && !isConnector(provider)) return null;
	const targets: Record<string, string> = {};
	if (typeof map === 'object' && map !== null && !Array.isArray(map)) {
		for (const [output, field] of Object.entries(map)) {
			const known = isConnector(provider) || outputType(provider, output) !== undefined;
			if (known && typeof field === 'string') {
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

/** Google Maps on a row's place or address: a link the person follows, nothing fetched. */
export function mapsUrl(ws: Workspace, rowId: string): string | null {
	const row = ws.live(rowId);
	if (row === undefined) return null;
	const fields = ws.fields(row.parent);
	const held = (provider: LookupProvider): string => {
		for (const field of fields) {
			const value = row.data[field.id];
			if (field.lookup?.provider === provider && typeof value === 'string' && value !== '') {
				return value;
			}
		}
		return '';
	};
	const address = held('address');
	const place = held('places') || (address === '' ? '' : ws.rowTitle(rowId));
	const query = [...new Set([place, address])].join(' ').trim();
	return query === ''
		? null
		: `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query })}`;
}

export const bare = (text: string): string =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Output → the field its name and type point at; a field takes one output at most. */
export function guessTargets(
	provider: LookupProvider,
	fields: readonly FieldDef[],
	self: string
): Record<string, string> {
	const map: Record<string, string> = {};
	const taken = new Set([self]);
	const outputs = Object.keys(LOOKUP_OUTPUTS[provider]) as (keyof typeof called)[];
	for (const exact of [true, false]) {
		for (const output of outputs) {
			if (output in map) continue;
			const found = fields.find((field) => {
				if (taken.has(field.id) || !outputFits(provider, output, field.type)) return false;
				const name = bare(field.name);
				const words = name.split(/[^\p{L}\d]+/u);
				return called[output].some((word) => (exact ? name === word : words.includes(word)));
			});
			if (found !== undefined) {
				map[output] = found.id;
				taken.add(found.id);
			}
		}
	}
	return map;
}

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
