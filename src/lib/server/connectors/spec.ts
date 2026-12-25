import { z } from 'zod';

import { CONNECTOR_AUTH, MAX_VALUES, QUERY_SLOT, VALUE_TYPES } from '../../core/connector.ts';
import type { ConnectorSpec } from '../../core/connector.ts';

export type Refusal = 'url' | 'inline' | 'auth' | 'names' | 'key' | 'count' | 'gone' | 'changed';

export class ConnectorRefused extends Error {
	constructor(readonly reason: Refusal) {
		super(`connector refused: ${reason}`);
		this.name = 'ConnectorRefused';
	}
}

const PATH = z.string().trim().min(1).max(200);

export const SPEC = z.strictObject({
	name: z.string().trim().min(1).max(60),
	url: z.string().trim().min(1).max(2000),
	items: z.string().trim().max(200).nullish(),
	title: PATH,
	subtitle: z.string().trim().max(200).nullish(),
	values: z
		.array(
			z.strictObject({
				name: z.string().trim().min(1).max(60),
				path: PATH,
				type: z.enum(VALUE_TYPES)
			})
		)
		.max(MAX_VALUES)
		.optional(),
	auth: z
		.strictObject({ kind: z.enum(CONNECTOR_AUTH), name: z.string().max(100).nullish() })
		.optional()
});

// Headers that change where or how the request itself goes.
const RESERVED = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'cookie']);

const SLOT = 'torselslot';

function checkedUrl(raw: string, keyParam: string | null): string {
	let url: URL;
	try {
		url = new URL(raw.replaceAll(QUERY_SLOT, SLOT));
	} catch {
		throw new ConnectorRefused('url');
	}
	if (url.protocol !== 'https:') throw new ConnectorRefused('url');
	if (url.username !== '' || url.password !== '') throw new ConnectorRefused('inline');
	// The typed words never choose the host: they go in the path or the query only.
	if (url.host.includes(SLOT) || !`${url.pathname}${url.search}`.includes(SLOT)) {
		throw new ConnectorRefused('url');
	}
	if (keyParam !== null && url.searchParams.has(keyParam)) throw new ConnectorRefused('inline');
	url.hash = '';
	return url.href.replaceAll(SLOT, QUERY_SLOT);
}

export function checkedSpec(input: z.infer<typeof SPEC>): ConnectorSpec {
	const kind = input.auth?.kind ?? 'none';
	const named = kind === 'header' || kind === 'query';
	const authName = named ? (input.auth?.name ?? '').trim() : null;
	if (
		authName !== null &&
		(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/u.test(authName) ||
			(kind === 'header' && RESERVED.has(authName.toLowerCase())))
	) {
		throw new ConnectorRefused('auth');
	}
	const values = input.values ?? [];
	if (new Set(values.map((value) => value.name.toLowerCase())).size !== values.length) {
		throw new ConnectorRefused('names');
	}
	return {
		name: input.name,
		url: checkedUrl(input.url, kind === 'query' ? authName : null),
		items: input.items || null,
		title: input.title,
		subtitle: input.subtitle || null,
		values,
		auth: { kind, name: authName }
	};
}
