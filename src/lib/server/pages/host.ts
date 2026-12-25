import type { Page, PageHost } from '../agent/page-tools.ts';
import { SourceFailure } from '../agent/source-tools.ts';
import { fetchesPrivate } from '../config.ts';
import { FetchRefused, guardedFetch } from '../net/guard.ts';
import { PullFailed, page } from '../sources/fetch.ts';
import { overLimit, siteBusy } from '../sources/limits.ts';
import { detectFormat } from '../sources/read.ts';
import { MAX_HREF, pageText } from './text.ts';

const WAIT_MS = 20_000;
const MAX_BYTES = 2 * 1024 * 1024;
/** What one turn may read, in characters: more would not fit the conversation, sent whole each time. */
const TURN_TEXT = 300_000;
const NONE = { kind: 'none', name: null } as const;

const WEB_PORTS = new Set(['', '80', '443']);

const asPage: typeof guardedFetch = async (target, request) => {
	const url = new URL(target);
	if (!WEB_PORTS.has(url.port) && !fetchesPrivate()) throw new SourceFailure('port');
	if (siteBusy(url.hostname)) throw new SourceFailure('busy');
	return guardedFetch(url, {
		...request,
		accept: 'text/html, text/markdown, text/plain, */*;q=0.5'
	});
};

function charsetOf(body: Buffer, type: string): string {
	const head = body.subarray(0, 2048).toString('latin1');
	return (
		/charset\s*=\s*["']?([\w-]+)/iu.exec(type)?.[1] ??
		/<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/iu.exec(head)?.[1] ??
		'utf-8'
	);
}

function decode(body: Buffer, type: string): string {
	try {
		return new TextDecoder(charsetOf(body, type)).decode(body);
	} catch {
		return new TextDecoder().decode(body);
	}
}

function failure(problem: string): SourceFailure {
	return new SourceFailure(problem === 'size' ? 'long' : problem);
}

/** How the assistant opens web pages: from this server, so each address passes the person's rules. */
export function pageHost(userId: string, found: (url: string) => boolean): PageHost {
	let last: { url: string; page: Page } | undefined;
	return {
		found,
		room: TURN_TEXT,
		kept: (url) => (last?.url === url || last?.page.url === url ? last.page : undefined),
		async read(url) {
			const start = URL.parse(url);
			if (start === null) throw new SourceFailure('url');
			if (overLimit('page', userId)) throw new SourceFailure('busy');
			let answer;
			try {
				const request = { url, auth: NONE, secret: null, rows: null };
				const deadline = Date.now() + WAIT_MS;
				answer = await page(asPage, start, start.origin, request, deadline, MAX_BYTES);
			} catch (error) {
				if (error instanceof PullFailed) throw failure(error.problem);
				if (error instanceof FetchRefused) throw failure(error.reason);
				throw error;
			}
			const { body } = answer;
			const type = answer.headers['content-type'] ?? '';
			if (body.subarray(0, 5).toString('latin1') === '%PDF-') throw new SourceFailure('pdf');
			if (body.subarray(0, 4096).includes(0)) throw new SourceFailure('binary');
			const text = decode(body, type);
			const read =
				detectFormat(body, type) === 'html' || type.toLowerCase().includes('html')
					? pageText(text, answer.url)
					: { title: '', text: text.trim() };
			if (read.text === '') throw new SourceFailure('blank');
			const opened = { url: answer.url.length > MAX_HREF ? url : answer.url, ...read };
			last = { url, page: opened };
			return opened;
		}
	};
}
