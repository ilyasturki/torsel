import type { Found, Item, LookupProvider } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { locale } from '../../i18n/runtime.ts';
import { slidingWindow } from '../auth/rate-limit.ts';
import { inLocale } from '../http/locale-store.ts';
import { address } from './address.ts';
import { books } from './books.ts';
import { films } from './films.ts';
import { foods } from './foods.ts';
import { places } from './places.ts';
import type { Query, Source } from './source.ts';

const SOURCES: Record<LookupProvider, Source> = { places, address, foods, books, films };

export const MIN_QUERY = 2;
export const MAX_QUERY = 200;

// Typing waits less than a pick; past either, the call goes on and the next try reads the cache.
const SEARCH_WAIT_MS = 5000;
const ITEMS_WAIT_MS = 12_000;

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHED = 500;

// Per account, whoever asks: the screen, the assistant or a token.
const asked = slidingWindow(60, 60 * 1000);

export function overLookupLimit(userId: string): boolean {
	return asked.hit(userId);
}

const cache = new Map<string, { at: number; value: unknown }>();

function cached<T>(key: string): T | undefined {
	const hit = cache.get(key);
	if (hit === undefined) return undefined;
	cache.delete(key);
	if (Date.now() - hit.at > DAY_MS) return undefined;
	cache.set(key, hit);
	return hit.value as T;
}

function keep(key: string, value: unknown): void {
	cache.delete(key);
	if (cache.size >= CACHED) cache.delete(cache.keys().next().value as string);
	cache.set(key, { at: Date.now(), value });
}

const running = new Map<string, Promise<unknown>>();

/** `call`'s answer within `wait`, else `missed`; a second asker joins the call still running. */
async function answered<T>(
	key: string,
	wait: number,
	missed: T,
	call: () => Promise<T>
): Promise<T> {
	let pending = running.get(key) as Promise<T> | undefined;
	if (pending === undefined) {
		pending = call().finally(() => running.delete(key));
		running.set(key, pending);
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<T>((done) => {
		timer = setTimeout(done, wait, missed);
	});
	try {
		return await Promise.race([pending, late]);
	} finally {
		clearTimeout(timer);
	}
}

export function resetLookups(): void {
	cache.clear();
	running.clear();
	asked.reset();
}

export function lookupId(provider: LookupProvider, id: string): boolean {
	return SOURCES[provider].id.test(id);
}

export type Results = { items: Found[]; attribution: string[] };

function warn(provider: LookupProvider, error: unknown): void {
	console.warn(`lookup ${provider}:`, error instanceof Error ? error.message : error);
}

/** Suggestions for what was typed; a provider that fails or is slow has none. */
export async function suggest(
	provider: LookupProvider,
	q: string,
	options: { near?: string | null; area?: boolean; language?: Locale | null } = {}
): Promise<Results> {
	const language = options.language ?? locale();
	return inLocale(language, () => search(provider, q, language, options));
}

async function search(
	provider: LookupProvider,
	q: string,
	language: Locale,
	options: { near?: string | null; area?: boolean }
): Promise<Results> {
	const source = SOURCES[provider];
	const query: Query = {
		language,
		near: options.near ?? null,
		area: options.area === true
	};
	const typed = q.trim().replace(/\s+/gu, ' ');
	if (typed.length < MIN_QUERY || typed.length > MAX_QUERY) return { items: [], attribution: [] };
	const key = JSON.stringify(['search', provider, typed.toLowerCase(), query]);
	let found = cached<Found[]>(key);
	found ??= await answered<Found[]>(key, SEARCH_WAIT_MS, [], async () => {
		try {
			const searched = await source.search(typed, query);
			for (const [id, item] of searched.known ?? []) {
				keep(JSON.stringify(['item', provider, id, query.language]), item);
			}
			if (searched.partial !== true) keep(key, searched.found);
			return searched.found;
		} catch (error) {
			warn(provider, error);
			return [];
		}
	});
	const ids = found.map((one) => one.id);
	return { items: found, attribution: ids.length === 0 ? [] : source.credits(ids) };
}

export async function details(
	provider: LookupProvider,
	ids: string[],
	asked?: Locale | null
): Promise<Map<string, Item>> {
	const language = asked ?? locale();
	return inLocale(language, () => held(provider, ids, language));
}

async function held(
	provider: LookupProvider,
	ids: string[],
	language: Locale
): Promise<Map<string, Item>> {
	const source = SOURCES[provider];
	const keyOf = (id: string) => JSON.stringify(['item', provider, id, language]);
	const out = new Map<string, Item>();
	const missing: string[] = [];
	for (const id of ids.filter((one) => source.id.test(one))) {
		const item = cached<Item>(keyOf(id));
		if (item === undefined) missing.push(id);
		else out.set(id, item);
	}
	if (missing.length > 0) {
		const call = JSON.stringify(['items', provider, missing, language]);
		type Read = Awaited<ReturnType<Source['items']>>;
		const read = await answered<Read>(call, ITEMS_WAIT_MS, [], async () => {
			try {
				const items = await source.items(missing, language);
				for (const [id, item, partial] of items) if (partial !== true) keep(keyOf(id), item);
				return items;
			} catch (error) {
				warn(provider, error);
				return [];
			}
		});
		for (const [id, item] of read) out.set(id, item);
	}
	return out;
}

export function credits(provider: LookupProvider, ids: string[]): string[] {
	return SOURCES[provider].credits(ids);
}
