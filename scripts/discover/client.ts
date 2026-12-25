export type Call = (
	name: string,
	args: Record<string, unknown>
) => Promise<Record<string, unknown>>;

export async function post(url: string, data: unknown, token?: string): Promise<Response> {
	const answer = await fetch(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream',
			...(token === undefined ? {} : { authorization: `Bearer ${token}` })
		},
		body: JSON.stringify(data)
	});
	if (!answer.ok) throw new Error(`${url} answered ${answer.status}: ${await answer.text()}`);
	return answer;
}

/** Says yes on every card waiting on an address, as the account's owner: a token for agents is refused here. */
export async function approveCards(origin: string, device: string): Promise<void> {
	const headers = { authorization: `Bearer ${device}` };
	const read = async (path: string) => {
		const answer = await fetch(`${origin}${path}`, { headers });
		if (!answer.ok) throw new Error(`reading ${path}: ${answer.status} ${await answer.text()}`);
		return answer.json();
	};
	for (const { id } of (await read('/api/ai/threads')) as { id: string }[]) {
		const { actions } = (await read(`/api/ai/threads/${id}`)) as {
			actions: { id: string; connection: { ask: string; approved?: boolean } | null }[];
		};
		for (const { id: action, connection } of actions) {
			if (connection?.ask !== 'reach' || connection.approved === true) continue;
			const answer = await fetch(`${origin}/api/ai/threads/${id}/actions/${action}`, {
				method: 'POST',
				headers
			});
			if (!answer.ok) throw new Error(`card not approved: ${answer.status} ${await answer.text()}`);
		}
	}
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export type Fill = { prompt: string; web: boolean; new_rows: boolean };

export type Client = Call & {
	/** The fill instructions of a space, by field id: the tools don't say them, the REST API does. */
	filled: (base: string) => Promise<Map<string, Fill>>;
};

export function mcp(origin: string, token: string): Client {
	const filled = async (base: string) => {
		for (;;) {
			const answer = await fetch(`${origin}/api/v1/bases/${base}`, {
				headers: { authorization: `Bearer ${token}` }
			});
			if (answer.status === 429) {
				await wait(10_000);
				continue;
			}
			if (!answer.ok) throw new Error(`reading ${base}: ${answer.status} ${await answer.text()}`);
			const { tables } = (await answer.json()) as {
				tables: { fields: { id: string; fill?: Fill }[] }[];
			};
			return new Map(
				tables
					.flatMap((table) => table.fields)
					.flatMap((field) => (field.fill === undefined ? [] : [[field.id, field.fill] as const]))
			);
		}
	};
	const call: Call = async (name, args) => {
		for (;;) {
			const answer = await post(
				`${origin}/api/mcp`,
				{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
				token
			);
			const body = await answer.text();
			const json = body.startsWith('{') ? body : (/^data: (.*)$/mu.exec(body)?.[1] ?? '');
			const { result } = JSON.parse(json) as {
				result?: {
					isError?: boolean;
					content: { text: string }[];
					structuredContent?: Record<string, unknown>;
				};
			};
			if (result && !result.isError) return result.structuredContent ?? {};
			const problem = result?.content[0]?.text ?? body;
			// The per-minute cap on a token's calls, or on a link's reads: the window passes.
			if (!/last minute/u.test(problem)) throw new Error(`${name}: ${problem}`);
			await wait(10_000);
		}
	};
	return Object.assign(call, { filled });
}
