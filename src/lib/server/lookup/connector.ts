/** A search on a service the account connected: one request, its JSON read by the connector's paths. */
import { createHash } from 'node:crypto';

import type { ConnectorSpec, ConnectorValue, Sample } from '../../core/connector.ts';
import { sentBody, sentUrl } from '../../core/connector.ts';
import type { Item } from '../../core/lookup.ts';
import { serviceFixture } from '../config.ts';
import type { ConnectorRow } from '../db/schema.ts';
import { FetchRefused, guardedFetch } from '../net/guard.ts';
import { PullFailed, page, unkeyed } from '../sources/fetch.ts';
import { ReadFailed, detectFormat, readBody, valueAt } from '../sources/read.ts';
import { open } from '../sources/secrets.ts';
import { list, record, valuesOf } from './source.ts';
import type { Source } from './source.ts';

const WAIT_MS = 8000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_RESULTS = 8;
const MAX_TEXT = 500;

export type Result = { id: string; title: string; subtitle: string; values: Item['values'] };

// `paths` is what the results hold, to tell whoever wrote a wrong one.
export type Read = { results: Result[]; paths: string[] };

export function samples({ results }: Read): Sample[] {
	return results.slice(0, 3).map(({ title, subtitle, values }) => ({ title, subtitle, values }));
}

/** What the key is sealed for: this account's connector, so it opens nowhere else. */
export function sealedFor(userId: string, id: string): string {
	return `connector:${userId}:${id}`;
}

// What is typed and the key both travel: never in clear, redirects included.
const httpsOnly: typeof guardedFetch = async (url, request) => {
	if (new URL(url).protocol !== 'https:') {
		throw new FetchRefused('scheme', 'a connected service is read over https');
	}
	const fixture = serviceFixture();
	const { hostname, pathname, search } = new URL(url);
	if (fixture !== '' && hostname === 'service.test') {
		return guardedFetch(`${fixture}${pathname}${search}`, { ...request, allowPrivate: true });
	}
	// Not even a server set to read its LAN lends that to a connector.
	return guardedFetch(url, { ...request, allowPrivate: false });
};

// A service that echoes its request would hand the key to the screen.
function scrubbed(body: Buffer, secret: string | null): Buffer {
	if (secret === null || secret.length < 8) return body;
	const forms = [
		secret,
		JSON.stringify(secret).slice(1, -1),
		encodeURIComponent(secret.toWellFormed()),
		new URLSearchParams({ k: secret }).toString().slice(2)
	];
	const text = body.toString('utf8');
	const clean = forms.reduce((out, form) => out.replaceAll(form, '…'), text);
	// An answer without the key keeps its own bytes.
	return clean === text ? body : Buffer.from(clean);
}

/** The texts at a dotted path; a list on the way gives each of its entries, or the one numbered. */
function textsAt(entry: unknown, path: string): { texts: string[]; listed: boolean } {
	let at: unknown[] = [entry];
	let listed = false;
	for (const key of path.split('.')) {
		at = at.flatMap((value) => {
			if (!Array.isArray(value)) return [record(value)[key]];
			if (/^\d+$/u.test(key)) return [value[Number(key)]];
			listed = true;
			return value.map((each) => record(each)[key]);
		});
	}
	const texts = at
		.flat()
		.filter((one) => ['string', 'number', 'boolean'].includes(typeof one))
		.map((one) => String(one).trim())
		.filter((one) => one !== '');
	return { texts, listed: listed || at.some(Array.isArray) };
}

function textAt(entry: unknown, path: string): string {
	return textsAt(entry, path).texts.join(', ').slice(0, MAX_TEXT);
}

function valueOf(entry: unknown, { path, type }: ConnectorValue): string {
	if (type !== 'choices') return textAt(entry, path);
	const { texts, listed } = textsAt(entry, path);
	// A list's entry is one choice whatever it holds; a lone "Drama, Comedy" is two.
	const text = listed ? texts.join('; ') : (texts[0] ?? '').replaceAll(', ', '; ');
	return text.slice(0, MAX_TEXT);
}

export async function search(spec: ConnectorSpec, secret: string | null, q: string): Promise<Read> {
	// A URL reads these as folders to climb, past the path the person approved.
	if (q === '.' || q === '..') return { results: [], paths: [] };
	const url = unkeyed(new URL(sentUrl(spec.url, q)), spec.auth);
	let answer;
	try {
		answer = await page(
			httpsOnly,
			url,
			url.origin,
			{
				url: spec.url,
				auth: spec.auth,
				secret,
				rows: null,
				body: spec.body ? sentBody(spec.body, q) : undefined
			},
			Date.now() + WAIT_MS,
			MAX_BYTES
		);
	} catch (error) {
		if (error instanceof PullFailed) throw error;
		throw new PullFailed(error instanceof FetchRefused ? error.reason : 'network');
	}
	const type = answer.headers['content-type'] ?? '';
	const body = scrubbed(answer.body, secret);
	if (detectFormat(body, type) !== 'json') throw new PullFailed('format');
	let feed;
	try {
		feed = readBody(body, type, spec.items);
	} catch (error) {
		throw new PullFailed(error instanceof ReadFailed ? error.reason : 'format');
	}
	const at = valueAt(JSON.parse(body.toString('utf8').replace(/^\uFEFF/u, '')), feed.rows);
	const entries = Array.isArray(at) ? list(at) : [at];
	const results: Result[] = [];
	for (const entry of entries) {
		if (results.length >= MAX_RESULTS) break;
		const title = textAt(entry, spec.title);
		if (title === '') continue;
		results.push({
			id: createHash('sha256').update(JSON.stringify(entry)).digest('hex').slice(0, 16),
			title,
			subtitle: spec.subtitle === null ? '' : textAt(entry, spec.subtitle),
			values: valuesOf(
				Object.fromEntries(spec.values.map((value) => [value.name, valueOf(entry, value)]))
			)
		});
	}
	return { results, paths: feed.paths };
}

export function specOf(row: ConnectorRow): ConnectorSpec {
	const { name, url, body, items, title, subtitle, values, auth, authName } = row;
	return { name, url, body, items, title, subtitle, values, auth: { kind: auth, name: authName } };
}

export function connectorSource(row: ConnectorRow): Source {
	return {
		id: /^[0-9a-f]{16}$/u,

		async search(q) {
			const secret = row.secret === null ? null : open(row.secret, sealedFor(row.userId, row.id));
			// Nothing leaves without the key the service takes.
			if (row.auth !== 'none' && secret === null) throw new PullFailed('auth');
			const { results } = await search(specOf(row), secret, q);
			return {
				found: results.map(({ id, title, subtitle }) => ({ id, title, subtitle })),
				known: results.map(({ id, title, values }): [string, Item] => [id, { title, values }])
			};
		},

		// One request a search, no second: what it brought is all there is.
		items: async () => [],

		credits: () => [new URL(row.url).host]
	};
}
