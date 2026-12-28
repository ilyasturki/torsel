import { z } from 'zod';

import { CONNECTOR_AUTH, MAX_VALUES, VALUE_TYPES } from '../../core/connector.ts';
import type { Connector, ConnectorSpec, Sample } from '../../core/connector.ts';
import { assistant as words } from '../../i18n/assistant.ts';
import type { ConnectorRow } from '../db/schema.ts';
import { askToReach, mayTry, tryAddress } from './outbound.ts';
import type { Tool, ToolContext } from './toolkit.ts';

export type Proposal = {
	id?: string;
	name: string;
	url: string;
	body?: string;
	items?: string;
	title: string;
	subtitle?: string;
	values?: { name: string; path: string; type: (typeof VALUE_TYPES)[number] }[];
	auth?: { kind: (typeof CONNECTOR_AUTH)[number]; name?: string };
	try: string;
};

export type Proposed = {
	connector: Connector;
	results: Sample[];
	/** The service asks for its key: only the person has it, so it was not tried. */
	needsKey: boolean;
	/** False where the address is the model's own: the person tries it from the card. */
	tried: boolean;
};

/** The account's connected services, for the tools. Never handed a key. */
export type ConnectorHost = {
	list(): Connector[];
	/** The row a search may use, once the person approved it. */
	approved(id: string): ConnectorRow | undefined;
	/** Keeps a service waiting for the person's yes, tried once first where `reachable` says so. */
	propose(
		proposal: Proposal,
		reachable: (spec: ConnectorSpec) => Promise<boolean>
	): Promise<Proposed>;
};

/** What the model is told a refused proposal means. */
export class ConnectorFailure extends Error {}

const PATH = z.string().describe('a dotted path inside one result, such as name or address.city');

const SERVICE = z.strictObject({
	id: z.string(),
	name: z.string(),
	host: z.string(),
	url: z.string(),
	body: z.string().optional(),
	items: z.string().optional(),
	title: z.string(),
	subtitle: z.string().optional(),
	auth: z.strictObject({ kind: z.enum(CONNECTOR_AUTH), name: z.string().optional() }),
	approved: z.boolean(),
	outputs: z.array(
		z.strictObject({ name: z.string(), path: z.string(), type: z.enum(VALUE_TYPES) })
	)
});

const seen = (one: Connector): z.infer<typeof SERVICE> => ({
	id: one.id,
	name: one.name,
	host: one.host,
	url: one.url,
	body: one.body ?? undefined,
	items: one.items ?? undefined,
	title: one.title,
	subtitle: one.subtitle ?? undefined,
	auth: { kind: one.auth.kind, name: one.auth.name ?? undefined },
	approved: one.approved,
	outputs: one.values.map(({ name, path, type }) => ({ name, path, type }))
});

function host(ctx: ToolContext, fail: (message: string) => never): ConnectorHost {
	return ctx.connectors ?? fail('connected services are not available here');
}

/** The tools that connect a service of the person's choosing; `fail` throws the toolkit's ToolError. */
export function connectorTools(fail: (message: string) => never): Tool[] {
	return [
		{
			name: 'list_services',
			title: 'List connected services',
			description:
				'The services the account connected, each an id a text field can suggest from (update_field lookup provider, or lookup), and what it is made of, to change it with connect_service. approved false: it waits for the person and answers nothing yet.',
			input: z.strictObject({}),
			output: z.strictObject({ services: z.array(SERVICE) }),
			kind: 'read',
			destructive: false,
			idempotent: true,
			run: (ctx) => ({ services: host(ctx, fail).list().map(seen) })
		},
		{
			name: 'connect_service',
			title: 'Connect a service',
			description:
				'Prepares a connection to a public search API the person describes, so that a text field suggests from it as they type. Read the API’s docs first. url is its https search address with {{query}} where the typed words go, in the path or the query string; for an API that takes POST, give body and {{query}} goes there. try is a word likely to have results, never one from their tables: it is searched once, which a card may ask them first when they did not give this address; for a service with a key, tried is then false, results is empty, and they type the key and check it themselves after approving. Nothing is connected until the person approves it on the card this leaves; the key, if the service needs one, is typed by them there or later in Settings: never ask for a key or put one in url. Then give the returned id to update_field as the field’s lookup provider, with fields mapping your values’ names to the table’s fields. id revises a service, giving it whole: a connected one then waits for their approval again.',
			input: z.strictObject({
				id: z.string().optional(),
				name: z.string().max(60).describe('the service’s name, as the person will read it'),
				url: z.string().max(2000),
				body: z
					.string()
					.max(4000)
					.optional()
					.describe('the JSON body of a POST search, as text, {{query}} inside one of its strings'),
				items: z
					.string()
					.optional()
					.describe(
						'the dotted path to the list of results in the JSON answer; the longest list is the default'
					),
				title: PATH.describe('the path of the name each result fills the field with'),
				subtitle: PATH.optional().describe('the path of the line that tells results apart'),
				values: z
					.array(z.strictObject({ name: z.string(), path: PATH, type: z.enum(VALUE_TYPES) }))
					.max(MAX_VALUES)
					.optional()
					.describe(
						'what else a pick can fill, each with a name in the table’s language; a list in the answer comes joined, and fills choices'
					),
				auth: z
					.strictObject({
						kind: z.enum(CONNECTOR_AUTH),
						name: z
							.string()
							.optional()
							.describe('the header or query parameter that carries the key')
					})
					.optional(),
				try: z.string().min(1).max(200)
			}),
			output: z.strictObject({
				id: z.string(),
				host: z.string(),
				needs_key: z.boolean(),
				tried: z.boolean(),
				results: z.array(
					z.strictObject({
						title: z.string(),
						subtitle: z.string(),
						values: z.record(z.string(), z.string())
					})
				)
			}),
			kind: 'write',
			destructive: false,
			idempotent: false,
			openWorld: true,
			run: async (ctx, input: Proposal) => {
				const services = host(ctx, fail);
				let made: Proposed;
				try {
					made = await services.propose(input, async (spec) => {
						const word = input.try.trim();
						if (mayTry(ctx, spec, word)) return true;
						const url = tryAddress(spec, word);
						if (spec.auth.kind !== 'none') {
							return (await ctx.clear?.('service', [url]))?.has(url) === true;
						}
						// Only a try can tell a keyless service's paths are wrong: it is asked for first.
						await askToReach(ctx, 'service', [{ url }], fail);
						return true;
					});
				} catch (error) {
					if (error instanceof ConnectorFailure) fail(error.message);
					throw error;
				}
				const { connector, results, needsKey, tried } = made;
				ctx.commit({
					summary: words.newConnection(connector.name),
					changes: [],
					applied: true,
					connection: { id: connector.id, ask: 'approve' }
				});
				return { id: connector.id, host: connector.host, needs_key: needsKey, tried, results };
			}
		},
		{
			name: 'remove_service',
			title: 'Remove a connected service',
			description:
				'Asks the person to remove a connected service: it leaves a card they confirm on. Nothing is removed until they do.',
			input: z.strictObject({ id: z.string() }),
			output: z.strictObject({ asked: z.string() }),
			kind: 'write',
			destructive: true,
			idempotent: false,
			run: (ctx, input: { id: string }) => {
				const found = host(ctx, fail)
					.list()
					.find((one) => one.id === input.id);
				if (found === undefined) fail(`no connected service ${input.id}`);
				ctx.commit({
					summary: words.dropConnection(found.name),
					changes: [],
					applied: true,
					connection: { id: found.id, ask: 'remove' }
				});
				return { asked: found.name };
			}
		}
	];
}
