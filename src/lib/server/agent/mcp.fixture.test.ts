import type { Database } from '../db/client.ts';
import type { McpCaller } from './mcp.ts';
import { serveMcp } from './mcp.ts';
import { approveReach } from './outbound.ts';
import { listThreads, readActions } from './threads.ts';

export function within<T>(promise: Promise<T>, ms = 3000): Promise<T> {
	return Promise.race([
		promise,
		new Promise<never>((_settle, fail) =>
			setTimeout(() => fail(new Error(`still pending after ${ms} ms`)), ms)
		)
	]);
}

export async function callTool(
	db: Database,
	caller: McpCaller,
	name: string,
	args: unknown
): Promise<{ isError?: boolean; text: string }> {
	const response = await serveMcp(
		db,
		caller,
		new Request('http://torsel.test/api/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: { name, arguments: args }
			})
		}),
		'test'
	);
	const body = await response.text();
	const { result } = JSON.parse(
		body.startsWith('{') ? body : (/^data: (.*)$/mu.exec(body)?.[1] ?? '')
	) as { result: { isError?: boolean; content: { text: string }[] } };
	return { isError: result.isError, text: result.content[0].text };
}

/** `callTool` for a person who approves each address the call asks about. */
export async function callApproved(
	db: Database,
	caller: McpCaller,
	name: string,
	args: unknown
): Promise<{ isError?: boolean; text: string }> {
	const first = await callTool(db, caller, name, args);
	if (first.isError !== true || !first.text.includes('asks them first')) return first;
	for (const { id } of listThreads(db, caller.userId)) {
		for (const action of readActions(db, id)) approveReach(db, caller.userId, id, action.id);
	}
	return callTool(db, caller, name, args);
}
