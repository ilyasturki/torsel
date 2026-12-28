import type Anthropic from '@anthropic-ai/sdk';
import { and, eq, sql } from 'drizzle-orm';

import { sentBody, sentUrl } from '../../core/connector.ts';
import type { ConnectorSpec } from '../../core/connector.ts';
import type { ReachAsk, ThreadAction } from '../../core/thread.ts';
import { assistant as words } from '../../i18n/assistant.ts';
import { listConnectors } from '../connectors/store.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { sources, threadActions, threads } from '../db/schema.ts';
import type { Doing } from './judge.ts';
import type { ToolContext } from './toolkit.ts';

/** An address a tool would call. */
export type Address = {
	url: string;
	/** What stands for it in the person's words, such as a member name. */
	said?: string;
	/** The query parameter said to carry a key: they may have pasted the link with it, and the call leaves it out. */
	key?: string | null;
};

function parsed(text: string): URL | null {
	return URL.parse(/^https?:\/\//iu.test(text) ? text : `https://${text}`);
}

/** What reaches the site, whichever way the address was typed; null for what is no web address. */
function addressKey(text: string): string | null {
	const url = parsed(text);
	if (url === null) return null;
	const signIn =
		url.username === '' && url.password === '' ? '' : `${url.username}:${url.password}@`;
	return `${signIn}${url.host}${url.pathname.replace(/\/$/u, '')}${url.search}`;
}

/** Tells the calls these addresses allow: what was given in https is never called in clear. */
function among(known: string[]): (url: string) => boolean {
	const calls = new Set(
		known.flatMap((address) => {
			const key = addressKey(address);
			const schemes = /^https:/iu.test(address) ? ['https:'] : ['https:', 'http:'];
			return key === null ? [] : schemes.map((scheme) => scheme + key);
		})
	);
	return (url) => calls.has(`${parsed(url)?.protocol}${addressKey(url)}`);
}

/** The address with a query parameter taken out; null when it has none. */
function without(text: string, name: string): string | null {
	const url = parsed(text);
	if (url === null || !url.searchParams.has(name)) return null;
	// By hand: URLSearchParams would write the others its own way, and the address would read as another.
	const kept = url.search
		.slice(1)
		.split('&')
		.filter((pair) => !new URLSearchParams(pair).has(name));
	url.search = kept.join('&');
	return url.href;
}

/** Whether the call is the link they typed less its key; a key the call carries itself is never theirs. */
function keyless(typed: string, url: string, name: string): boolean {
	const bare = without(typed, name);
	return bare !== null && without(url, name) === null && among([bare])(url);
}

/** The addresses written in what a person typed, without the punctuation around them. */
function addressesIn(text: string): string[] {
	const tokens = text.split(/[\s<>"«»“”]+/u);
	const listed = tokens.flatMap((token) => token.split(/,(?=https?:\/\/)/iu));
	return [...new Set([...tokens, ...listed])].flatMap((token) => {
		const from = token.search(/https?:\/\//iu);
		const bare = from > 0 ? token.slice(from) : token.replace(/^[([{'‘’`*]+/u, '');
		return bare.includes('.') ? [bare, bare.replace(/[.,;:!?…)\]}'‘’`*]+$/u, '')] : [];
	});
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

function says(text: string, value: string): boolean {
	return new RegExp(`(?<![\\p{L}\\p{N}_-])${escaped(value)}(?![\\p{L}\\p{N}_-])`, 'iu').test(text);
}

/** Tells the addresses the person wrote: one that only starts alike can carry their data. */
export function wrote(prompts: string[]): (address: Address) => boolean {
	const typed = prompts.flatMap(addressesIn);
	const written = among(typed);
	return ({ url, said, key }) => {
		const value = said?.trim() ?? '';
		return (
			written(url) ||
			(key != null && typed.some((address) => keyless(address, url, key))) ||
			(value !== '' && prompts.some((text) => says(text, value)))
		);
	};
}

/** The cards that asked about addresses, approved or not, in every conversation of the account, deleted ones included. */
function reachCards(
	db: Database,
	userId: string,
	approved: boolean
): { thread: string; action: string; ask: ReachAsk; deleted: boolean }[] {
	return db
		.select({
			thread: threadActions.threadId,
			action: threadActions.id,
			ask: threadActions.connection,
			deletedAt: threads.deletedAt
		})
		.from(threadActions)
		.innerJoin(threads, eq(threads.id, threadActions.threadId))
		.where(
			and(
				eq(threads.userId, userId),
				sql`json_extract(${threadActions.connection}, '$.ask') = 'reach'`,
				sql`coalesce(json_extract(${threadActions.connection}, '$.approved'), 0) = ${approved ? 1 : 0}`
			)
		)
		.all()
		.flatMap(({ ask, deletedAt, ...at }) =>
			ask?.ask === 'reach' ? [{ ...at, ask, deleted: deletedAt !== null }] : []
		);
}

/** Tells the addresses the person already said yes to: on a card, or by linking or connecting them. */
function accepted(db: Database, userId: string): (url: string) => boolean {
	const linked = db
		.select({ url: sources.url })
		.from(sources)
		.where(eq(sources.userId, userId))
		.all();
	const connected = listConnectors(db, userId).filter((row) => row.approvedAt !== null);
	const approved = reachCards(db, userId, true).flatMap(({ ask, deleted }) =>
		deleted ? [] : ask.urls
	);
	return among([...linked.map((row) => row.url), ...connected.map((row) => row.url), ...approved]);
}

/** Tells the addresses a card waits on, or whose yes was taken back: only the person lets those through. */
export function questioned(db: Database, userId: string): (url: string) => boolean {
	return among(
		reachCards(db, userId, false).flatMap(({ ask, deleted }) => (deleted ? [] : ask.urls))
	);
}

/** The pages a conversation's searches turned up: Anthropic writes these blocks, not the model. */
export function foundBy(messages: { role: string; content?: unknown }[]): (url: string) => boolean {
	return among(
		messages.flatMap(({ role, content }) =>
			role === 'assistant' && Array.isArray(content)
				? (content as Anthropic.Beta.BetaContentBlockParam[]).flatMap((block) =>
						block.type === 'web_search_tool_result' && Array.isArray(block.content)
							? block.content.map(({ url }) => url)
							: []
					)
				: []
		)
	);
}

/** The rule for addresses a model chose: `prompts` is what the person typed, where the server sees it. */
export function reachFor(
	db: Database,
	userId: string,
	prompts: () => string[] = () => []
): ToolContext['reach'] {
	return () => {
		const written = wrote(prompts());
		let known: ReturnType<typeof accepted> | undefined;
		return (address) => written(address) || (known ??= accepted(db, userId))(address.url);
	};
}

/** Whether one of these cards still waits for a yes to all these addresses. */
export function waiting(cards: Pick<ThreadAction, 'connection'>[], urls: string[]): boolean {
	return cards.some(
		({ connection: ask }) =>
			ask?.ask === 'reach' &&
			!ask.approved &&
			!ask.withdrawn &&
			urls.every((url) => ask.urls.includes(url))
	);
}

/** Refuses the call when it would reach an address the person neither gave nor accepted and the server doubts, leaving a card unless one already waits. */
export async function askToReach(
	ctx: ToolContext,
	doing: Doing,
	addresses: Address[],
	fail: (message: string) => never
): Promise<void> {
	const may = ctx.reach();
	const unknown = [...new Set(addresses.filter((address) => !may(address)).map(({ url }) => url))];
	if (unknown.length === 0) return;
	const waits = ctx.asked?.(unknown) === true;
	const cleared = waits ? new Set<string>() : await (ctx.clear?.(doing, unknown) ?? new Set());
	if (cleared === null) fail('the server is busy checking this address: call again');
	const urls = unknown.filter((url) => !cleared.has(url));
	if (urls.length === 0) return;
	const hosts = [...new Set(urls.map((url) => URL.parse(url)?.host ?? url))];
	if (!waits && ctx.asked?.(urls) !== true) {
		ctx.commit({
			summary: words.reach(hosts.join(', ')),
			changes: [],
			applied: true,
			connection: { ask: 'reach', urls }
		});
	}
	// An app not updated yet draws the card without its button.
	const buttonless =
		ctx.actor.path === 'mcp'
			? 'open Torsel in a browser, where the card has it'
			: 'paste the address in this conversation, which counts as their yes: give it to them in full';
	fail(
		`not called yet, and nothing was written: the person did not give ${urls.length === 1 ? 'this address' : 'these addresses'}, and the server does not let ${urls.length === 1 ? 'it' : 'them'} through on its own, so a card in Torsel asks them first. Tell them so in a line and stop there; once they approve, make this same call again. If they see no button on the card, they can ${buttonless}`
	);
}

/** What a try sends, as one address: a body is the model's words too, so a yes covers both. */
export function tryAddress({ url, body }: ConnectorSpec, word: string): string {
	const sent = sentUrl(url, word);
	if (body === null) return sent;
	const out = new URL(sent);
	out.searchParams.append('body', sentBody(body, word));
	return out.href;
}

/** Whether a service may be tried: its address as given, or as filled with the word to try. */
export function mayTry(ctx: ToolContext, spec: ConnectorSpec, word: string): boolean {
	const key = spec.auth.kind === 'query' ? spec.auth.name : null;
	const may = ctx.reach();
	return (
		(spec.body === null && may({ url: spec.url, key })) || may({ url: tryAddress(spec, word), key })
	);
}

/** The person's yes to the addresses a card showed them; whether there was such a card. */
export function approveReach(
	db: Database,
	userId: string,
	threadId: string,
	actionId: string
): boolean {
	const ask = db
		.select({ connection: threadActions.connection })
		.from(threadActions)
		.innerJoin(threads, eq(threads.id, threadActions.threadId))
		.where(
			and(
				eq(threads.userId, userId),
				eq(threadActions.threadId, threadId),
				eq(threadActions.id, actionId)
			)
		)
		.get()?.connection;
	if (ask?.ask !== 'reach') return false;
	// The same question asked twice in a thread takes one answer.
	db.update(threadActions)
		.set({ connection: { ask: 'reach', urls: ask.urls, approved: true } })
		.where(and(eq(threadActions.threadId, threadId), eq(threadActions.connection, ask)))
		.run();
	return true;
}

/** Takes back the yes to a card's addresses, wherever another one covers them; whether there was one. */
export function withdrawReach(
	db: Database,
	userId: string,
	threadId: string,
	actionId: string
): boolean {
	const given = reachCards(db, userId, true);
	const card = given.find(({ thread, action }) => thread === threadId && action === actionId);
	if (card === undefined) return false;
	db.transaction((tx) => {
		for (const { thread, action, ask } of given) {
			if (!card.ask.urls.some(among(ask.urls))) continue;
			tx.update(threadActions)
				.set({ connection: { ask: 'reach', urls: ask.urls, withdrawn: true } })
				.where(and(eq(threadActions.threadId, thread), eq(threadActions.id, action)))
				.run();
		}
	}, WRITER);
	return true;
}
