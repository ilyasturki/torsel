import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

let repo = '';

const run = (command: string, args: string[]) =>
	execFileSync(command, args, { cwd: repo, encoding: 'utf8' }).trim();
const git = (...args: string[]) => run('git', args);
const version = (day: string) => run(join(import.meta.dirname, 'release-version.sh'), [day]);
const notes = () => run(join(import.meta.dirname, 'release-notes.sh'), []);

function commit(title: string, file: string) {
	mkdirSync(dirname(join(repo, file)), { recursive: true });
	writeFileSync(join(repo, file), title);
	git('add', '.');
	git('commit', '-m', title);
}

beforeEach(() => {
	repo = mkdtempSync(join(tmpdir(), 'release-'));
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'T');
	git('config', 'user.email', 't@example.com');
	git('config', 'commit.gpgsign', 'false');
	git('config', 'tag.gpgsign', 'false');
	git('config', 'core.hooksPath', '/dev/null');
	commit('start', 'src/app.html');
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('release-version.sh', () => {
	test('the first release of a day is the bare date, later ones count up', () => {
		expect(version('2026-12-04')).toBe('2026.12.4');
		git('tag', 'v2026.12.4');
		expect(version('2026-12-04')).toBe('2026.12.4.2');
		git('tag', 'v2026.12.4.9');
		expect(version('2026-12-04')).toBe('2026.12.4.10');
		expect(version('2026-12-05')).toBe('2026.12.5');
	});

	test('another day sharing a prefix does not count', () => {
		git('tag', 'v2026.12.14');
		expect(version('2026-12-01')).toBe('2026.12.1');
	});
});

describe('release-notes.sh', () => {
	test('a released commit has nothing left to release', () => {
		expect(notes()).toBe('- start');
		git('tag', 'v2026.12.4');
		expect(notes()).toBe('');
	});

	test('a change to the server, its tests or the docs releases nothing', () => {
		git('tag', 'v2026.12.4');
		for (const file of [
			'README.md',
			'nix/module.nix',
			'src/lib/server/db.ts',
			'src/routes/api/health/+server.ts',
			'src/hooks.server.ts',
			'src/lib/client/api.test.ts',
			'tests/e2e/app.spec.ts'
		])
			commit(file, file);
		expect(notes()).toBe('');
	});

	test('the app and its Android shell are released, newest first', () => {
		git('tag', 'v2026.12.4');
		commit('screen', 'src/routes/app/+page.svelte');
		commit('readme', 'README.md');
		commit('manifest', 'android/app/src/main/AndroidManifest.xml');
		expect(notes()).toBe('- manifest\n- screen');
	});
});
