import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { guardedFetch } from '../net/guard.ts';

export type Query = {
	language: Locale;
	/** "lat,lon". */
	near: string | null;
	/** Places: towns and districts to search around, instead of venues. */
	area: boolean;
};

export type Searched = {
	found: Found[];
	/** Items the search already answered in full, so picking one costs no call. */
	known?: [string, Item][];
	/** One of its sources failed: not to be cached. */
	partial?: boolean;
};

export type Source = {
	/** The shape an id must have before it reaches a URL. */
	id: RegExp;
	search(q: string, query: Query): Promise<Searched>;
	/** A `partial` item lacks what a failed source holds: not to be cached. */
	items(ids: string[], language: Locale): Promise<[string, Item, partial?: boolean][]>;
	credits(ids: string[]): string[];
};

// The software and where it lives, nothing about the account: what the providers ask to be told.
const USER_AGENT = 'Torsel (+https://github.com/ilyasturki/torsel)';

export async function getJson(
	url: URL,
	maxBytes = 2 * 1024 * 1024,
	timeoutMs = 15_000
): Promise<unknown> {
	const answer = await guardedFetch(url, {
		accept: 'application/json',
		headers: { 'user-agent': USER_AGENT },
		timeoutMs,
		maxBytes,
		maxRedirects: 2
	});
	if (answer.status !== 200) throw new Error(`${url.host} answered ${answer.status}`);
	return JSON.parse(answer.body.toString('utf8'));
}

export function urlWith(base: string, params: Record<string, string | string[]>): URL {
	const url = new URL(base);
	for (const [name, value] of Object.entries(params)) {
		for (const each of [value].flat()) url.searchParams.append(name, each);
	}
	return url;
}

/** `call`, given up on past `ms`: what another source found is not held back for it. */
export async function within<T>(ms: number, call: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, fail) => {
		timer = setTimeout(fail, ms, new Error(`no answer in ${ms} ms`));
	});
	try {
		return await Promise.race([call, late]);
	} finally {
		clearTimeout(timer);
	}
}

const MAX_WAIT_MS = 5000;

/** Holds calls `ms` apart for the whole server; past five seconds of queue a call gives up. */
export function spaced(ms: number): () => Promise<void> {
	let next = 0;
	return async () => {
		const now = Date.now();
		const at = Math.max(now, next);
		if (at - now > MAX_WAIT_MS) throw new Error('too many calls waiting');
		next = at + ms;
		if (at > now) await new Promise((done) => setTimeout(done, at - now));
	};
}

export function record(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

export function list(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

export function str(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

/** An address on one line, for a field with none beside it for the town. */
export function wholeAddress(street: string, postcode: string, city: string): string {
	return street && city ? `${street}, ${[postcode, city].filter(Boolean).join(' ')}` : street;
}

export function valuesOf(entries: Record<string, unknown>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(entries)) {
		if ((typeof value === 'number' && Number.isFinite(value)) || str(value) !== '') {
			out[key] = String(value).trim();
		}
	}
	return out;
}
