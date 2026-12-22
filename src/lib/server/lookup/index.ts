import type { Found, Item, LookupProvider } from '../../core/lookup.ts';
import { locale } from '../../i18n/runtime.ts';
import { slidingWindow } from '../auth/rate-limit.ts';
import { books } from './books.ts';
import { films } from './films.ts';
import { foods } from './foods.ts';
import { places } from './places.ts';
import type { Query, Source } from './source.ts';

const SOURCES: Record<LookupProvider, Source> = { places, foods, books, films };

export const MIN_QUERY = 2;
export const MAX_QUERY = 200;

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

export function resetLookups(): void {
	cache.clear();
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
	options: { near?: string | null; area?: boolean } = {}
): Promise<Results> {
	const source = SOURCES[provider];
	const query: Query = {
		language: locale(),
		near: options.near ?? null,
		area: options.area === true
	};
	const typed = q.trim().replace(/\s+/gu, ' ');
	if (typed.length < MIN_QUERY || typed.length > MAX_QUERY) return { items: [], attribution: [] };
	const key = JSON.stringify(['search', provider, typed.toLowerCase(), query]);
	let found = cached<Found[]>(key);
	if (found === undefined) {
		try {
			const searched = await source.search(typed, query);
			found = searched.found;
			for (const [id, item] of searched.known ?? []) {
				keep(JSON.stringify(['item', provider, id, query.language]), item);
			}
			if (searched.partial !== true) keep(key, found);
		} catch (error) {
			warn(provider, error);
			found = [];
		}
	}
	const ids = found.map((one) => one.id);
	return { items: found, attribution: ids.length === 0 ? [] : source.credits(ids) };
}

/** What these suggestions hold, in one call to the provider for those not at hand. */
export async function details(provider: LookupProvider, ids: string[]): Promise<Map<string, Item>> {
	const source = SOURCES[provider];
	const language = locale();
	const keyOf = (id: string) => JSON.stringify(['item', provider, id, language]);
	const out = new Map<string, Item>();
	const missing: string[] = [];
	for (const id of ids.filter((one) => source.id.test(one))) {
		const item = cached<Item>(keyOf(id));
		if (item === undefined) missing.push(id);
		else out.set(id, item);
	}
	if (missing.length > 0) {
		try {
			for (const [id, item] of await source.items(missing, language)) {
				keep(keyOf(id), item);
				out.set(id, item);
			}
		} catch (error) {
			warn(provider, error);
		}
	}
	return out;
}

export function credits(provider: LookupProvider, ids: string[]): string[] {
	return SOURCES[provider].credits(ids);
}
