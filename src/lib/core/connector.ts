/** A service the account connected: a search URL and the paths that read its answer. Data, never code. */
import type { FieldType } from './model.ts';

export const VALUE_TYPES = [
	'text',
	'number',
	'date',
	'url',
	'choice',
	'choices'
] as const satisfies readonly FieldType[];

export type ValueType = (typeof VALUE_TYPES)[number];

export const CONNECTOR_AUTH = ['none', 'header', 'query', 'bearer'] as const;

export type ConnectorAuth = { kind: (typeof CONNECTOR_AUTH)[number]; name: string | null };

export type ConnectorValue = { name: string; path: string; type: ValueType };

export type ConnectorSpec = {
	name: string;
	/** https, with `{{query}}` in its path or query where the typed words go. */
	url: string;
	/** A JSON body holding `{{query}}`: the search is then a POST. */
	body: string | null;
	/** Dotted path to the list of results; null takes the longest one. */
	items: string | null;
	title: string;
	subtitle: string | null;
	values: ConnectorValue[];
	auth: ConnectorAuth;
};

/** One result as a person sees it before approving: its name, its second line, what it would fill. */
export type Sample = { title: string; subtitle: string; values: Record<string, string> };

export type Connector = ConnectorSpec & {
	id: string;
	host: string;
	hasKey: boolean;
	approved: boolean;
	/** Waits again after having been approved: the card says it changes a connected service. */
	revises: boolean;
	/** The word it was tried with, and what came back. */
	example: string | null;
	sample: Sample[];
	/** Moves with every change: an approval names the one it saw. */
	version: number;
};

export const QUERY_SLOT = '{{query}}';
// Survives URL parsing, which the braces don't.
const SLOT_WORD = 'torselslot';

export const MAX_CONNECTORS = 20;
export const MAX_VALUES = 12;

export function missesKey({ auth, hasKey }: Connector): boolean {
	return auth.kind !== 'none' && !hasKey;
}

/** The address as a search sends it, with the typed words in its slot. */
export function sentUrl(url: string, words: string): string {
	return url.replaceAll(QUERY_SLOT, encodeURIComponent(words.toWellFormed()));
}

/** Where a search goes, as a person reads it: the typed words' slot as an ellipsis. */
export function askedAddress(url: string): string {
	const { host, pathname } = new URL(url.replaceAll(QUERY_SLOT, SLOT_WORD));
	return `${host}${pathname === '/' ? '' : pathname.replaceAll(SLOT_WORD, '…')}`;
}

/** The JSON body as a search sends it: the words go inside strings only, so they stay words. */
export function sentBody(body: string, words: string): string {
	const typed = words.toWellFormed();
	return JSON.stringify(JSON.parse(body), (_, value: unknown) =>
		typeof value === 'string' ? value.replaceAll(QUERY_SLOT, () => typed) : value
	);
}

function leaves(value: unknown, name: string): [string, string][] {
	if (typeof value !== 'object' || value === null) return [[name, String(value)]];
	return Object.entries(value).flatMap(([key, one]) =>
		leaves(one, Array.isArray(value) ? name : name === '' ? key : `${name}.${key}`)
	);
}

/** Every name and value a search carries, the address's and the body's alike. */
export function sentValues({ url, body }: Pick<ConnectorSpec, 'url' | 'body'>): [string, string][] {
	const inAddress = [...new URL(url.replaceAll(QUERY_SLOT, SLOT_WORD)).searchParams].map(
		([name, value]): [string, string] => [name, value.replaceAll(SLOT_WORD, QUERY_SLOT)]
	);
	return body === null ? inAddress : [...inAddress, ...leaves(JSON.parse(body), '')];
}
