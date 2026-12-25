import { decodeEntities } from '../sources/xml.ts';

const SKIPPED = new Set(['script', 'style', 'svg', 'template', 'iframe', 'object']);

const BLOCKS = new Set(
	'address article aside blockquote body br dd details dialog div dl dt fieldset figcaption figure footer form header hr main nav ol p pre section summary table tr ul'.split(
		' '
	)
);

const MARKS: Record<string, string> = {
	acute: '\u0301',
	grave: '\u0300',
	circ: '\u0302',
	uml: '\u0308',
	tilde: '\u0303',
	cedil: '\u0327',
	ring: '\u030A'
};

const NAMED: Record<string, string> = {
	nbsp: ' ',
	laquo: '«',
	raquo: '»',
	ldquo: '“',
	rdquo: '”',
	lsquo: '‘',
	rsquo: '’',
	hellip: '…',
	ndash: '–',
	mdash: '—',
	middot: '·',
	bull: '•',
	deg: '°',
	times: '×',
	euro: '€',
	pound: '£',
	copy: '©',
	reg: '®',
	trade: '™',
	rarr: '→',
	larr: '←',
	oelig: 'œ',
	OElig: 'Œ',
	aelig: 'æ',
	AElig: 'Æ',
	szlig: 'ß',
	oslash: 'ø',
	Oslash: 'Ø'
};

export const MAX_HREF = 2000;
const MAX_TITLE = 300;
const MAX_TEXT = 2_000_000;

function decoded(text: string): string {
	return decodeEntities(
		text.replace(/&([a-z]{2,8});/giu, (whole, name: string) => {
			const mark = MARKS[name.slice(1)];
			return NAMED[name] ?? (mark === undefined ? whole : `${name[0]}${mark}`.normalize('NFC'));
		})
	);
}

function hrefOf(tag: string, base: string): string | null {
	const found = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/iu.exec(tag);
	const href = found?.[1] ?? found?.[2] ?? found?.[3];
	if (href === undefined || href.startsWith('#')) return null;
	const url = URL.parse(decoded(href.trim()), base);
	if (url?.protocol !== 'https:' && url?.protocol !== 'http:') return null;
	return url.href.length > MAX_HREF ? null : url.href;
}

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));

/** Whether the tag hides what it holds from whoever looks at the page; a style sheet can too, unseen here. */
function hides(tag: string): boolean {
	if (!/hidden|none/iu.test(tag)) return false;
	const style = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(tag);
	return (
		/\shidden(?=[\s=/>])/iu.test(tag.replace(/"[^"]*"|'[^']*'/gu, '""')) ||
		/(?:^|[;\s])(?:display\s*:\s*none|visibility\s*:\s*hidden)/iu.test(
			style?.[1] ?? style?.[2] ?? ''
		)
	);
}

/** What a web page says, its headings, lists and links kept as Markdown writes them, and its hidden text marked. */
export function pageText(html: string, base: string): { title: string; text: string } {
	const out: string[] = [];
	let size = 0;
	let title = '';
	let pre = false;
	let link: { href: string; at: number } | null = null;
	let hidden: { name: string; depth: number } | null = null;
	let at = 0;

	const put = (piece: string): void => {
		out.push(piece);
		size += piece.length;
	};
	const say = (raw: string): void => {
		const text = decoded(raw);
		if (pre) {
			put(text);
			return;
		}
		const line = text.replace(/\s+/gu, ' ');
		const after = out.at(-1);
		const bare = after === undefined || /\s$/u.test(after) ? line.trimStart() : line;
		if (bare !== '') put(bare);
	};
	const closeLink = (): void => {
		if (link === null) return;
		const said = out.splice(link.at).join('').trim();
		if (said !== '') put(`[${said}](${link.href})`);
		link = null;
	};

	while (at < html.length && size < MAX_TEXT) {
		const open = html.indexOf('<', at);
		if (open < 0) {
			say(html.slice(at));
			break;
		}
		if (open > at) say(html.slice(at, open));
		if (html.startsWith('<!--', open)) {
			const end = html.indexOf('-->', open + 4);
			at = end < 0 ? html.length : end + 3;
			continue;
		}
		if (!/[a-z/!?]/iu.test(html[open + 1] ?? '')) {
			say('<');
			at = open + 1;
			continue;
		}
		const close = html.indexOf('>', open);
		if (close < 0) break;
		const tag = html.slice(open, close + 1);
		at = close + 1;
		const ends = tag[1] === '/';
		const name = (/^<\/?([a-z][a-z0-9-]*)/iu.exec(tag)?.[1] ?? '').toLowerCase();

		// A paragraph's end tag may be left out: the next block ends it.
		if (
			hidden?.name === 'p' &&
			name !== 'br' &&
			(BLOCKS.has(name) || /^(?:h[1-6]|li)$/u.test(name))
		) {
			hidden = null;
			put(']');
		}

		if (hidden === null) {
			if (!ends && !VOID.has(name) && !SKIPPED.has(name) && hides(tag)) {
				hidden = { name, depth: 1 };
				say(' [hidden on the page: ');
			}
		} else if (name === hidden.name) {
			hidden.depth += ends ? -1 : 1;
			if (hidden.depth === 0) {
				hidden = null;
				put(']');
			}
		}

		if (!ends && (SKIPPED.has(name) || name === 'title')) {
			if (tag.endsWith('/>')) continue;
			const last = new RegExp(`</${name}`, 'giu');
			last.lastIndex = at;
			const end = last.exec(html)?.index ?? html.length;
			if (name === 'title' && title === '') {
				title = decoded(html.slice(at, end)).replace(/\s+/gu, ' ').trim().slice(0, MAX_TITLE);
			}
			const past = html.indexOf('>', end);
			at = past < 0 ? html.length : past + 1;
		} else if (name === 'a') {
			closeLink();
			const href = ends ? null : hrefOf(tag, base);
			if (href !== null) link = { href, at: out.length };
		} else if (/^h[1-6]$/u.test(name)) {
			closeLink();
			put(ends ? '\n\n' : `\n\n${'#'.repeat(Number(name[1]))} `);
		} else if (name === 'li') {
			if (!ends) put('\n- ');
		} else if (name === 'td' || name === 'th') {
			if (ends) put(' | ');
		} else if (BLOCKS.has(name)) {
			if (name === 'pre') pre = !ends;
			put(name === 'p' ? '\n\n' : '\n');
		}
	}
	closeLink();

	const lines: string[] = [];
	for (const line of out.join('').split('\n')) {
		const kept = line.trimEnd();
		if (kept !== '' || (lines.at(-1) ?? '') !== '') lines.push(kept);
	}
	return { title, text: lines.join('\n').trim() };
}
