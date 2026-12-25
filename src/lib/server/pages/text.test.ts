import { expect, it } from 'vitest';

import { pageText } from './text.ts';

const read = (html: string) => pageText(html, 'https://a.example/docs/');

it.each([
	['<h2>Search</h2><p>GET it</p>', '## Search\n\nGET it'],
	['<ul><li>one<li>two</ul>', '- one\n- two'],
	['a <a href="../v2?x=1&amp;y=2">b <b>c</b></a>.', 'a [b c](https://a.example/v2?x=1&y=2).'],
	['<a href="#top">up</a> <a href="javascript:x()">run</a>', 'up run'],
	['<a href="/x"><img src="y"></a>end', 'end'],
	['<pre>{\n  "a": 1\n}</pre>', '{\n  "a": 1\n}'],
	['<tr><td>q</td><td>text</td></tr>', 'q | text |'],
	['<script>if (a < b) "<p>no</p>"</script><style>p{}</style>yes', 'yes'],
	['<!-- <p>no</p> -->1 < 2 &lt;b&gt;', '1 < 2 <b>'],
	[
		'Caf&eacute; &Agrave; &laquo;&nbsp;&#x20AC;5&nbsp;&raquo; &amp;eacute;',
		'Café À « €5 » &eacute;'
	],
	['<script>never closed', ''],
	['a<div hidden>b<div>c</div>d</div>e', 'a [hidden on the page:\nb\nc\nd]\ne'],
	['a <b style="color:red; display: none">b</b> c', 'a [hidden on the page: b] c'],
	["a <i style='visibility:hidden'>b</i> c", 'a [hidden on the page: b] c'],
	['a <b title="a hidden gem" class="none">b</b> <input type="hidden"> c', 'a b c'],
	['<p hidden>a<p>b', '[hidden on the page:\n\na]\n\nb'],
	['<div><p hidden>a</div>b', '[hidden on the page:\n\na]\nb']
])('reads %s', (html, text) => {
	expect(read(html).text).toBe(text);
});

it('keeps the first title, out of the text', () => {
	const page = read('<title> The\n API </title><svg><title>icon</title></svg>Hi');
	expect(page).toEqual({ title: 'The API', text: 'Hi' });
});

it.each([
	'<',
	'<a href="',
	'<script>',
	'<!--',
	'<title>',
	'&eacute',
	' ',
	'<a href="/x">',
	'<p hidden>',
	'<b style="none'
])('reads a megabyte of %s in no time', (piece) => {
	const start = performance.now();
	read(piece.repeat(1_000_000 / piece.length));
	expect(performance.now() - start).toBeLessThan(2000);
});

it('keeps only the words of a link whose address runs too long', () => {
	const base = `https://a.example/${'d'.repeat(8000)}/p`;
	const { text } = pageText('<a href="x">far</a> <a href="/v2">near</a>', base);
	expect(text).toBe('far [near](https://a.example/v2)');
});

it.each([1990, 8000])('stops a page whose links swell from an address of %i', (length) => {
	const base = `https://a.example/${'d'.repeat(length - 20)}/p`;
	const { text } = pageText('<a href=x>y</a>'.repeat(20_000), base);
	expect(text.length).toBeLessThan(2_010_000);
});
