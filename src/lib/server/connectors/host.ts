import type { ConnectorSpec } from '../../core/connector.ts';
import { ConnectorFailure } from '../agent/connector-tools.ts';
import type { ConnectorHost, Proposal } from '../agent/connector-tools.ts';
import { problemText } from '../agent/source-tools.ts';
import { inputProblem } from '../agent/toolkit.ts';
import type { Database } from '../db/client.ts';
import { overLookupLimit } from '../lookup/index.ts';
import { search } from '../lookup/connector.ts';
import type { Read } from '../lookup/connector.ts';
import { PullFailed } from '../sources/fetch.ts';
import { ConnectorRefused, SPEC, checkedSpec } from './spec.ts';
import type { Refusal } from './spec.ts';
import {
	approvedConnector,
	listConnectors,
	publicConnector,
	sameDoor,
	saveConnector
} from './store.ts';

const REFUSALS: Record<Refusal, string> = {
	url: 'url must be an https link with {{query}} in its path or query string, after the host, or with a body that holds it',
	body: 'body must be a JSON object, as text, with {{query}} inside one of its strings',
	inline:
		'the link or the body carries a key: take it out and give its header or query parameter in auth; the person types the key themselves',
	auth: 'give the header or query parameter that carries the key, a plain name',
	names: 'two values share a name',
	count: 'the account has as many connected services as it may keep',
	gone: 'no such service',
	changed: 'the service changed meanwhile'
};

async function tried(proposal: Proposal, reachable: (spec: ConnectorSpec) => Promise<boolean>) {
	const { id: _, try: word, ...input } = proposal;
	const described = SPEC.safeParse(input);
	if (!described.success) throw new ConnectorFailure(inputProblem(SPEC, described.error));
	const spec = checkedSpec(described.data);
	if (!(await reachable(spec))) {
		return { spec, results: [], needsKey: spec.auth.kind !== 'none', tried: false };
	}
	let read: Read;
	try {
		// Never with a stored key: a conversation must not choose where one is used.
		read = await search(spec, null, word.trim());
	} catch (error) {
		if (!(error instanceof PullFailed)) throw error;
		// Without its key a service answers 401, 403 or another error status; the rest is a wrong URL.
		if (spec.auth.kind !== 'none' && (error.problem === 'auth' || error.problem === 'status'))
			return { spec, results: [], needsKey: true, tried: true };
		throw new ConnectorFailure(problemText(error.problem));
	}
	const results = read.results.slice(0, 3).map(({ title, subtitle, values }) => ({
		title,
		subtitle,
		values
	}));
	if (results.length === 0) {
		throw new ConnectorFailure(
			read.paths.length === 0
				? `no result for "${word}": the answer holds no list there; fix url or items first, with the same word. Another word makes another address, which the person may have to approve again: change it only once, for one sure to have results`
				: `no title read for "${word}": fix items and title, with the same word; the answer holds ${read.paths.slice(0, 40).join(', ')}`
		);
	}
	const unread = spec.values.filter((value) => results.every((one) => !one.values[value.name]));
	if (unread.length > 0) {
		throw new ConnectorFailure(
			`nothing at ${unread.map((value) => value.path).join(', ')}; the results hold ${read.paths.slice(0, 40).join(', ')}`
		);
	}
	return { spec, results, needsKey: false, tried: true };
}

/** The assistant's and MCP's way to connect services, as the account. */
export function connectorHost(db: Database, userId: string): ConnectorHost {
	return {
		list: () => listConnectors(db, userId).map(publicConnector),
		approved: (id) => approvedConnector(db, userId, id),
		propose: async (proposal, reachable) => {
			if (overLookupLimit(userId)) {
				throw new ConnectorFailure('too many lookups in the last minute; wait and call again');
			}
			try {
				const { spec, results, needsKey, tried: ran } = await tried(proposal, reachable);
				const revised = listConnectors(db, userId).find((row) =>
					proposal.id === undefined
						? row.approvedAt === null && row.name === spec.name
						: row.id === proposal.id
				);
				if (proposal.id !== undefined && revised === undefined) {
					throw new ConnectorFailure(REFUSALS.gone);
				}
				// Saving it would drop the key, with no yes from the person.
				if (revised !== undefined && revised.secret !== null && !sameDoor(revised, spec)) {
					throw new ConnectorFailure(
						'this service holds the person’s key, which only goes where they gave it: leave id out and give another name to propose a new one'
					);
				}
				const row = saveConnector(db, userId, {
					id: revised?.id,
					spec,
					approved: false,
					example: proposal.try.trim(),
					sample: results
				});
				return { connector: publicConnector(row), results, needsKey, tried: ran };
			} catch (error) {
				if (error instanceof ConnectorRefused) throw new ConnectorFailure(REFUSALS[error.reason]);
				throw error;
			}
		}
	};
}
