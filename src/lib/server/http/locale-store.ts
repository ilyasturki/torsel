import { AsyncLocalStorage } from 'node:async_hooks';

import type { Locale } from '../../i18n/locale.ts';
import { readServerLocale, readServerTags } from '../../i18n/runtime.ts';

export const store = new AsyncLocalStorage<{ locale: Locale; tags: readonly string[] }>();
readServerLocale(() => store.getStore()?.locale);
readServerTags(() => store.getStore()?.tags);

/** Server text in `locale`, for work that outlives the request's own context. */
export function inLocale<T>(locale: Locale, run: () => T): T {
	return store.run({ locale, tags: [] }, run);
}
