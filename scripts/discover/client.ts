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

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The tools of a server's MCP endpoint, called with a token. */
export function mcp(origin: string, token: string): Call {
	return async (name, args) => {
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
}
