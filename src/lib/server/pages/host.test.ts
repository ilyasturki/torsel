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

let sites: Record<string, { body?: string; location?: string; type?: string }>;
let person = 0;

beforeEach(() => {
	sites = {};
	person += 1;
	fetched.mockReset();
	fetched.mockImplementation((target, { maxBytes }: GuardedRequest): Promise<Fetched> => {
		const url = String(target);
		const { body = 'Hello', location, type = 'text/plain' } = sites[url] ?? {};
		if (body.length > maxBytes) return Promise.reject(new FetchRefused('size', 'too long'));
		return Promise.resolve({
			url,
			status: location === undefined ? 200 : 302,
			headers: { 'content-type': type, ...(location === undefined ? {} : { location }) },
			body: Buffer.from(body)
		});
	});
});

type Answer = { url: string; title: string; text: string; next?: number };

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

	it('goes on with a page that moved, by either address, without asking', async () => {
		const asked = 'http://moved.example/doc';
		const landed = 'https://www.moved.example/doc';
		sites[asked] = { location: landed };
		sites[landed] = { body: 'a'.repeat(60_000) + 'b' };
		const read = turn([asked]);

		const first = (await read(asked)) as Answer;
		expect(first).toMatchObject({ url: landed, next: 60_000 });
		for (const url of [landed, asked]) {
			expect(await read(url, first.next)).toMatchObject({ text: 'b' });
		}
		expect(await read(landed)).toContain('asks them first');
		expect(calls()).toEqual([asked, landed]);
		expect(toolNamed('read_page')?.description).toContain('the same url as the first time');
	});

	it('says a page cannot be reached when it leads to a malformed address', async () => {
		sites[doc] = { location: 'https://[nowhere/' };
		expect(await turn([doc])(doc)).toBe('the link could not be reached');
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

	it('cuts a page’s title to a line, however long the page makes it', async () => {
		sites[doc] = {
			type: 'text/html',
			body: `<title>${'long '.repeat(400_000)}</title><p>Hello</p>`
		};
		const answer = (await turn([doc])(doc)) as Answer;
		expect(answer.text).toBe('Hello');
		expect(answer.title).toBe('long '.repeat(60));
	});

	it('gives back the address asked when the page led to one too long to repeat', async () => {
		const moved = 'https://a.example/moved';
		sites[moved] = { location: `https://a.example/${'a'.repeat(15_000)}` };
		expect(await turn([moved])(moved)).toMatchObject({ url: moved, text: 'Hello' });
	});

	it('counts a page’s title and address in what a turn has read', async () => {
		const docs = Array.from({ length: 30 }, (_, at) => `https://s${at}.example/`.padEnd(2000, 'a'));
		for (const url of docs) {
			const body = `<title>${'t'.repeat(500)}</title>${'a'.repeat(10_000)}`;
			sites[url] = { type: 'text/html', body };
		}
		const read = turn(docs);
		const answers = [];
		for (const url of docs) answers.push(await read(url));
		const opened = answers.filter((answer) => typeof answer === 'object');
		expect(opened).toHaveLength(Math.ceil(300_000 / (10_000 + 300 + 2000)));
	});

	it('calls no port but those of the web, on a redirect either', async () => {
		const moved = 'https://a.example/moved';
		sites[moved] = { location: 'https://b.example:22/' };
		const given = ['https://b.example:8443/', moved, 'http://b.example:443/', 'http://b.example/'];
		const read = turn(given);
		const answers = [];
		for (const url of given) answers.push(await read(url));

		expect(answers.map((answer) => typeof answer)).toEqual([
			'string',
			'string',
			'object',
			'object'
		]);
		expect(answers[0]).toContain('80 and 443');
		expect(answers[1]).toBe(answers[0]);
		expect(calls()).toEqual(given.slice(1));
	});

	it('calls one site 60 times a minute at most, all accounts together', async () => {
		vi.useFakeTimers();
		try {
			const url = 'https://target.example/';
			const refused = [];
			for (let at = 0; at < 80; at += 1) {
				const answer = await turn([url], `crowd-${at % 4}`)(url);
				if (typeof answer === 'string') refused.push(answer);
			}
			expect(calls()).toHaveLength(60);
			expect(refused).toHaveLength(20);
			expect(refused[0]).toContain('wait a minute');
			expect(typeof (await turn([doc], 'crowd-0')(doc))).toBe('object');

			// What was refused did not count: the site opens again a minute after the calls it took.
			vi.advanceTimersByTime(60_000);
			expect(typeof (await turn([url], 'crowd-0')(url))).toBe('object');
		} finally {
			vi.useRealTimers();
		}
	});
});
