import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ToolContext } from '../agent/toolkit.ts';
import { runTool, toolNamed } from '../agent/toolkit.ts';
import type { Fetched, GuardedRequest } from '../net/guard.ts';
import { FetchRefused, guardedFetch } from '../net/guard.ts';
import { pageHost } from './host.ts';

vi.mock('../net/guard.ts', async (original) => ({
	...(await original<typeof import('../net/guard.ts')>()),
	guardedFetch: vi.fn()
}));

const fetched = vi.mocked(guardedFetch);

let sites: Record<string, { body?: string; location?: string }>;
let person = 0;

beforeEach(() => {
	sites = {};
	person += 1;
	fetched.mockReset();
	fetched.mockImplementation((target, { maxBytes }: GuardedRequest): Promise<Fetched> => {
		const url = String(target);
		const { body = 'Hello', location } = sites[url] ?? {};
		if (body.length > maxBytes) return Promise.reject(new FetchRefused('size', 'too long'));
		return Promise.resolve({
			url,
			status: location === undefined ? 200 : 302,
			headers: { 'content-type': 'text/plain', ...(location === undefined ? {} : { location }) },
			body: Buffer.from(body)
		});
	});
});

type Answer = { url: string; text: string; next?: number };

/** One turn's read_page, for a person who gave every address in `given`. */
function turn(given: string[], userId = `person-${person}`) {
	const pages = pageHost(userId, () => false);
	const ctx = {
		pages,
		reach:
			() =>
			({ url }: { url: string }) =>
				given.includes(url),
		actor: { user: userId, path: 'assistant' },
		commit: () => undefined
	} as unknown as ToolContext;
	return async (url: string, from?: number): Promise<Answer | string> => {
		const outcome = await runTool(ctx, toolNamed('read_page')!, { url, from });
		return outcome.ok ? (outcome.result as Answer) : outcome.error;
	};
}

const calls = () => fetched.mock.calls.map(([url]) => String(url));

describe('read_page', () => {
	const doc = 'https://a.example/doc';

	it('reads a page to its end in one download', async () => {
		sites[doc] = { body: 'a'.repeat(60_000) + 'b'.repeat(60_000) + 'c' };
		const read = turn([doc]);
		const first = (await read(doc)) as Answer;
		const second = (await read(doc, first.next)) as Answer;
		const third = (await read(doc, second.next)) as Answer;
		expect([first, second, third].map(({ text }) => text[0] + text.length)).toEqual([
			'a60000',
			'b60000',
			'c1'
		]);
		expect(third.next).toBeUndefined();
		expect(calls()).toEqual([doc]);

		await read(doc);
		expect(calls()).toEqual([doc, doc]);
	});

	it('refuses a page over 2 MB, in words of its own', async () => {
		sites[doc] = { body: 'a'.repeat(2 * 1024 * 1024 + 1) };
		expect(await turn([doc])(doc)).toBe('the page is over 2 MB');
	});

	it('stops once a turn has read 300,000 characters, and starts anew on the next', async () => {
		const docs = Array.from({ length: 7 }, (_, at) => `https://a.example/${at}`);
		for (const url of docs) sites[url] = { body: 'a'.repeat(60_000) };
		const read = turn(docs);
		const answers = [];
		for (const url of docs) answers.push(await read(url));

		expect(answers.map((answer) => typeof answer)).toEqual([
			...Array.from({ length: 5 }, () => 'object'),
			'string',
			'string'
		]);
		expect(answers[5]).toContain('answer from them');
		expect(calls()).toHaveLength(5);
		expect(typeof (await turn(docs)(docs[5]))).toBe('object');
	});
});
