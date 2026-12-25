// The source line behind a `script_error`'s `place`, from a build of that version with source maps:
// `bunx vite build --sourcemap hidden`, `BUILD_TARGET=app` in front for the app: a bare `--sourcemap` renames the chunks.
import { globSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { dirname, join, relative } from 'node:path';

const [place = ''] = process.argv.slice(2);
const [file, line, column] = place.split(':');
const maps = globSync(`{build/app,build/server/client}/_app/**/${file}.map`);
if (maps.length === 0) {
	console.error(`no source map for ${file}: build this version with --sourcemap hidden first`);
	process.exit(1);
}
for (const map of maps) {
	const found = new SourceMap(JSON.parse(readFileSync(map, 'utf8'))).findEntry(
		Number(line) - 1,
		Number(column) - 1
	);
	if (!('originalSource' in found)) continue;
	const source = relative('.', join(dirname(map), found.originalSource));
	console.log(`${source}:${found.originalLine + 1}:${found.originalColumn + 1}`);
}
