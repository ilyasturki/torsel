import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SOURCES = ['src/lib', 'src/routes'];

function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(path);
		return /\.(svelte|ts)$/u.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : [];
	});
}

const CHECKS: [string, RegExp][] = [
	[
		'a radius outside the tokens',
		/\brounded(?!-box\b|-panel\b|-none\b)(?:-[a-z0-9]+)*\b(?=[\s'"`:}])/u
	],
	['a shadow outside the tokens', /\bshadow(?!-raised\b|-float\b|-none\b)-[a-z0-9]+/u],
	['an arbitrary size', /[\s'"`:](?:[a-z-]+-)?\[\d[^\]]*(?:px|rem|em|dvh|vh|%)\]/u],
	['a second grey for text', /\bink-2\b/u],
	['a stylesheet of its own', /<style[\s>]/u],
	['a font or icon set the design ruled out', /fontsource-variable\/geist|@lucide\/|font-serif/u]
];

/** The rest of the scale is the site's. */
const APP_TEXT = /\btext-(?:xs|lg|xl|[2-9]xl|hero|hero-lg|display|h1|h2)\b/u;

describe('design tokens', () => {
	const sources = SOURCES.flatMap(files).map((path) => ({
		path,
		text: readFileSync(path, 'utf8')
	}));

	it.each(CHECKS)('no view uses %s', (_, pattern) => {
		expect(sources.filter(({ text }) => pattern.test(text)).map(({ path }) => path)).toEqual([]);
	});

	const views = sources.filter(({ path }) => !path.startsWith('src/lib/ui/'));

	it.each([
		['bits-ui directly', /from\s+'bits-ui'/u],
		['a raw form control', /<(?:input|textarea|select)(?=[\s/>])/u]
	])('no view uses %s: src/lib/ui has the part', (_, pattern) => {
		expect(views.filter(({ text }) => pattern.test(text)).map(({ path }) => path)).toEqual([]);
	});

	it('the app keeps to its text roles: title, base, sm, a grid cell, a chart figure', () => {
		const app = sources.filter(({ path }) =>
			/^src\/(?:lib\/(?:views|ui)|routes\/app)\//u.test(path)
		);
		expect(app.filter(({ text }) => APP_TEXT.test(text)).map(({ path }) => path)).toEqual([]);
	});

	it('finds the views it checks', () => {
		expect(sources.length).toBeGreaterThan(20);
	});
});
