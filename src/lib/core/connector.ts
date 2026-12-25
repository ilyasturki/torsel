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
	/** The last four characters of the key, when one is stored. */
	hint: string | null;
	hasKey: boolean;
	approved: boolean;
	/** The word it was tried with, and what came back. */
	example: string | null;
	sample: Sample[];
	/** Moves with every change: an approval names the one it saw. */
	version: number;
};

export const QUERY_SLOT = '{{query}}';

export const MAX_CONNECTORS = 20;
export const MAX_VALUES = 12;

/** What an approval card or the settings show as sent: the URL with the typed words in its slot. */
export function sentUrl(url: string, words: string): string {
	return url.replaceAll(QUERY_SLOT, encodeURIComponent(words.toWellFormed()));
}
