import { error, json } from '@sveltejs/kit';
import { z } from 'zod';

import { connections as words } from '../../i18n/connections.ts';
import { errors } from '../../i18n/errors.ts';
import { getDatabase } from '../db/client.ts';
import { overLookupLimit } from '../lookup/index.ts';
import type { Asked } from '../lookup/index.ts';
import { isConnector, isLookupProvider } from '../../core/lookup.ts';
import { PullFailed } from '../sources/fetch.ts';
import { problemText } from '../sources/http.ts';
import { ConnectorRefused, SPEC, checkedSpec } from './spec.ts';
import { approvedConnector } from './store.ts';

const STATUS: Record<ConnectorRefused['reason'], number> = {
	url: 400,
	inline: 400,
	auth: 400,
	body: 400,
	names: 400,
	count: 409,
	gone: 404,
	changed: 409
};

function failure(problem: PullFailed['problem']): string {
	if (problem === 'auth') return words.problems.auth;
	if (problem === 'limit') return problemText(problem);
	const silent = problem === 'network' || problem === 'timeout' || problem === 'address';
	return silent ? words.problems.silent : words.problems.unread;
}

/** What failed, said to the person; a failure of the service is theirs to fix, never a server error. */
export function refusal(thrown: unknown, keyed = true): Response {
	if (thrown instanceof ConnectorRefused) {
		const message = words.refused[thrown.reason];
		return json({ problem: thrown.reason, message }, { status: STATUS[thrown.reason] });
	}
	if (thrown instanceof PullFailed) {
		const problem = !keyed && thrown.problem === 'auth' ? 'status' : thrown.problem;
		return json({ problem: thrown.problem, message: failure(problem) }, { status: 422 });
	}
	throw thrown;
}

export function limited(userId: string): void {
	if (overLookupLimit(userId)) error(429, errors.tooMany);
}

/** The provider an account may search: a built-in one, or its own approved connector. */
export function askedProvider(userId: string, provider: string | null): Asked | undefined {
	if (isLookupProvider(provider)) return provider;
	return isConnector(provider) ? approvedConnector(getDatabase(), userId, provider) : undefined;
}

const SECRET = z.string().max(4000).nullish();

const SAVE = z.strictObject({
	spec: SPEC,
	secret: SECRET,
	example: z.string().max(200).nullish()
});

const KEY = z.strictObject({
	version: z.number().int().positive(),
	secret: z.string().trim().min(1).max(4000)
});

const APPROVE = z.strictObject({ approve: z.number().int().positive(), secret: SECRET });

const RESTORE = z.strictObject({ restore: z.literal(true) });

const TRY = z.strictObject({
	spec: SPEC,
	id: z.string().max(40).optional(),
	secret: SECRET,
	q: z.string().trim().min(1).max(200)
});

function parsed<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
	const result = schema.safeParse(body);
	if (!result.success) error(400, words.refused.url);
	return result.data;
}

/** An app from before bodies sends a spec without one: the stored body stays. */
export function keepingBody(sent: unknown, stored: string | null | undefined): unknown {
	if (stored == null || typeof sent !== 'object' || sent === null || !('spec' in sent)) return sent;
	const { spec } = sent;
	if (typeof spec !== 'object' || spec === null || 'body' in spec) return sent;
	return { ...sent, spec: { ...spec, body: stored } };
}

export function keyBody(body: unknown) {
	return parsed(KEY, body);
}

export function saveBody(body: unknown) {
	const input = parsed(SAVE, body);
	return {
		spec: checkedSpec(input.spec),
		secret: input.secret ?? null,
		example: input.example ?? null
	};
}

export function patchBody(body: unknown) {
	if (typeof body === 'object' && body !== null) {
		if ('approve' in body) return { approval: parsed(APPROVE, body), saved: null };
		if ('restore' in body) {
			parsed(RESTORE, body);
			return { approval: null, saved: null };
		}
	}
	return { approval: null, saved: saveBody(body) };
}

export function tryBody(body: unknown) {
	const input = parsed(TRY, body);
	return { ...input, spec: checkedSpec(input.spec) };
}
