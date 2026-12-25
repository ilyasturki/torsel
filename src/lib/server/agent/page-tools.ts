import { z } from 'zod';

import { askToReach } from './outbound.ts';
import { SourceFailure, problemText } from './source-tools.ts';
import type { Tool } from './toolkit.ts';

export type Page = { url: string; title: string; text: string };

export type PageHost = {
	/** Whether a web search of this conversation turned this very address up. */
	found(url: string): boolean;
	/** The characters this turn may still be given. */
	room: number;
	/** The page opened last, when this address asked for it or is where it led: its next part comes without a new call. */
	kept(url: string): Page | undefined;
	read(url: string): Promise<Page>;
};

const MAX_TEXT = 60_000;

/** The tool that opens a web page; `fail` throws the toolkit's ToolError. */
export function pageTools(fail: (message: string) => never): Tool[] {
	return [
		{
			name: 'read_page',
			title: 'Read a web page',
			description:
				'Opens a web page and returns its text, links included: an API’s docs, a page web_search found, one the person gave. Any other address, a link on a page included, is checked first, and waits for their yes on a card when it raises a doubt or carries something from their tables to a site that is not known. It runs no scripts and reads no PDF. next is there when the text goes on: call again with the same url as the first time, whatever url came back, and next as from.',
			input: z.strictObject({
				url: z.string().describe('the http(s) address, exactly as it was found or given'),
				from: z.number().int().min(0).optional().describe('where to go on, as next said')
			}),
			output: z.strictObject({
				url: z.string(),
				title: z.string(),
				text: z.string(),
				next: z.number().optional()
			}),
			kind: 'read',
			destructive: false,
			idempotent: true,
			openWorld: true,
			run: async (ctx, input: { url: string; from?: number }) => {
				const pages = ctx.pages ?? fail('web pages cannot be read here');
				if (pages.room <= 0) {
					fail(
						'the pages read for this message already hold as much text as one reply takes: answer from them, and tell the person which pages you left out'
					);
				}
				const url = input.url.trim();
				if (!/^https?:$/u.test(URL.parse(url)?.protocol ?? '')) fail(problemText('url'));
				const from = input.from ?? 0;
				const kept = from > 0 ? pages.kept(url) : undefined;
				if (kept === undefined && !pages.found(url)) {
					await askToReach(ctx, 'page', [{ url }], fail);
				}
				try {
					const page = kept ?? (await pages.read(url));
					const end = from + MAX_TEXT;
					const text = page.text.slice(from, end);
					pages.room -= text.length + page.title.length + page.url.length;
					return {
						url: page.url,
						title: page.title,
						text,
						...(end < page.text.length ? { next: end } : {})
					};
				} catch (error) {
					if (error instanceof SourceFailure) fail(problemText(error.code));
					throw error;
				}
			}
		}
	];
}
