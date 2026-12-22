import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';

import { Hlc } from '../../core/clock.ts';
import type { Change, Rec } from '../../core/model.ts';
import type { SyncRequest, SyncResponse } from '../../core/protocol.ts';
import { Workspace } from '../../core/workspace.ts';
import { createUser, issueToken } from '../auth/accounts.ts';
import type { Database } from '../db/client.ts';
import { loadWorkspace } from '../db/records.ts';
import { records } from '../db/schema.ts';
import { createHandle } from '../http/handle.ts';

type Handler = (event: RequestEvent) => Promise<Response> | Response;

const ROUTES = Object.entries(
	import.meta.glob<Record<string, Handler>>('/src/routes/api/**/+server.ts')
).map(([file, load]) => {
	const route = file.slice('/src/routes'.length, -'/+server.ts'.length);
	const params: string[] = [];
	const pattern = route.replaceAll(/\[(\w+)\]/gu, (_, name: string) => {
		params.push(name);
		return '([^/]+)';
	});
	return { route, load, params, regex: new RegExp(`^${pattern}$`, 'u') };
});

export const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);

export type Answer = { status: number; body: any };

let db: Database;

/** The database the routes run on, which the test file mocks `getDatabase` with. */
export function runOn(database: Database): void {
	db = database;
}

export async function call(
	token: string,
	method: string,
	path: string,
	body?: unknown,
	type = 'application/json'
): Promise<Answer> {
	const url = new URL(path, 'https://torsel.test');
	const bytes =
		body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body);
	const request = new Request(url, {
		method,
		headers: {
			authorization: `Bearer ${token}`,
			accept: 'application/json, text/event-stream',
			...(bytes !== undefined && { 'content-type': type })
		},
		body: bytes as BodyInit | undefined
	});
	const found = ROUTES.flatMap((route) => {
		const match = route.regex.exec(url.pathname);
		return match === null ? [] : [{ ...route, match }];
	}).toSorted((a, b) => a.params.length - b.params.length)[0];
	const module = await found.load();
	const event = {
		url,
		request,
		params: Object.fromEntries(
			found.params.map((name, at) => [name, decodeURIComponent(found.match[at + 1])])
		),
		route: { id: found.route },
		cookies: { get: () => undefined },
		getClientAddress: () => '127.0.0.1',
		locals: {}
	} as unknown as RequestEvent;
	const response = await createHandle(() => db)({
		event,
		resolve: async (resolved) => {
			try {
				return await module[method](resolved);
			} catch (thrown) {
				const { status, body: said } = thrown as { status?: number; body?: unknown };
				if (status === undefined) throw thrown;
				return Response.json(said, { status });
			}
		}
	});
	const text = await response.text();
	const data = /^data: (.*)$/mu.exec(text)?.[1] ?? text;
	return { status: response.status, body: data.startsWith('{') ? JSON.parse(data) : data };
}

/** An account, and one device of it that syncs as the app does. */
export class Person {
	readonly ws = new Workspace();
	readonly hlc: Hlc;
	readonly pending = new Map<string, Rec>();
	readonly cursors = new Map<string, { watermark: number; mark?: string }>();
	watermark = 0;
	mark: string | undefined;

	constructor(
		readonly email: string,
		readonly id: string,
		readonly token: string,
		readonly api: string
	) {
		this.hlc = new Hlc(email.split('@')[0]);
	}

	act(changes: Change[]): void {
		for (const change of changes) {
			const { rec } = this.ws.stamp(change, this.hlc.tick());
			this.pending.set(rec.id, rec);
		}
	}

	async send(extra: Partial<SyncRequest> = {}): Promise<SyncResponse> {
		const answer = await call(this.token, 'POST', '/api/sync', {
			watermark: this.watermark,
			mark: this.mark,
			push: [],
			...(this.cursors.size > 0 && { shares: Object.fromEntries(this.cursors) }),
			...extra
		});
		expect(answer.status).toBe(200);
		return answer.body;
	}

	/** Everything unsent goes, everything new comes: twice, since a table is first announced, then asked for. */
	async sync(): Promise<SyncResponse> {
		const push = [...this.pending.values()];
		this.pending.clear();
		const answer = await this.send({ push });
		for (const rec of answer.records) this.ws.put(rec);
		this.watermark = answer.watermark;
		this.mark = answer.mark;
		let fresh = false;
		for (const { base, changes } of answer.shared ?? []) {
			this.ws.replace(base);
			for (const rec of changes?.records ?? []) this.ws.replace(rec);
			if (changes !== undefined) {
				this.cursors.set(base.id, { watermark: changes.watermark, mark: changes.mark });
			} else {
				this.cursors.set(base.id, { watermark: 0 });
				fresh = true;
			}
		}
		for (const base of this.cursors.keys()) {
			if (!answer.shared?.some((held) => held.base.id === base)) this.cursors.delete(base);
		}
		return fresh ? this.sync() : answer;
	}

	async answer(id: string, answer = 'accept'): Promise<Answer> {
		return call(this.token, 'POST', `/api/invitations/${id}`, { answer });
	}

	async tool(name: string, args: unknown): Promise<{ isError?: boolean; text: string }> {
		const { body } = await call(this.api, 'POST', '/api/mcp', {
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name, arguments: args }
		});
		return { isError: body.result.isError, text: body.result.content[0].text };
	}
}

export async function person(email: string): Promise<Person> {
	const user = await createUser(db, email, 'correct horse');
	const token = issueToken(db, user.id, 'Phone', 'device').token;
	return new Person(email, user.id, token, issueToken(db, user.id, 'Agent', 'api').token);
}

export const held = (user: Person): Workspace => loadWorkspace(db, user.id);
export const storedRec = (user: Person, id: string): Rec | undefined => held(user).get(id);
/** All an account holds, as text: what must not have moved, or not hold a word. */
export const all = (user: Person): string =>
	JSON.stringify(
		db
			.select({ record: records.record, seq: records.seq })
			.from(records)
			.where(eq(records.userId, user.id))
			.orderBy(records.id)
			.all()
	);
