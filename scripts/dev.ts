import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { createServer } from 'vite';

import type { ImageRef } from '../src/lib/core/images.ts';

import { post } from './discover/client.ts';
import { account, seed } from './sample.ts';

const { values } = parseArgs({
	options: {
		host: { type: 'string' },
		port: { type: 'string' },
		strictPort: { type: 'boolean' }
	}
});

// Node's 250 ms per address is too short for this server's own first answers on a loaded machine.
setDefaultAutoSelectFamilyAttemptTimeout(10_000);

// Before anything loads `.env`: only a DATABASE_PATH given to this command counts.
const own = (process.env.DATABASE_PATH ?? '') !== '';
const work = own ? '' : mkdtempSync(join(tmpdir(), 'torsel-dev-'));

if (!own) {
	process.env.DATABASE_PATH = join(work, 'torsel.db');
	process.on('exit', () => rmSync(work, { recursive: true, force: true }));
	process.on('SIGINT', () => process.exit(130));
	process.on('SIGHUP', () => process.exit(129));
}

const server = await createServer({
	server: {
		host: values.host,
		port: values.port === undefined ? undefined : Number(values.port),
		strictPort: values.strictPort
	}
});
await server.listen();
server.printUrls();

/** The examples a new account's first device sends it, sent here as that device would. */
async function addExamples(origin: string, token: string): Promise<void> {
	// Through Vite: Node alone cannot strip what these modules use of TypeScript.
	const load = async <T>(path: string) => (await server.ssrLoadModule(path)) as T;
	const { discoverChanges, DISCOVER } = await load<typeof import('../src/lib/discover/build.ts')>(
		'/src/lib/discover/build.ts'
	);
	const { default: names } =
		await load<typeof import('../src/lib/i18n/names.ts')>('/src/lib/i18n/names.ts');
	const { SEEDED } = await load<typeof import('../src/lib/core/clock.ts')>('/src/lib/core/clock.ts');
	const { imagesValue } =
		await load<typeof import('../src/lib/core/images.ts')>('/src/lib/core/images.ts');
	const { pushBatch } =
		await load<typeof import('../src/lib/core/protocol.ts')>('/src/lib/core/protocol.ts');
	const { Workspace } =
		await load<typeof import('../src/lib/core/workspace.ts')>('/src/lib/core/workspace.ts');

	const send = async (changes: ReturnType<typeof discoverChanges>) => {
		const ws = new Workspace();
		for (const change of changes) ws.stamp(change, SEEDED);
		for (let left = [...ws.records.values()]; left.length > 0; ) {
			const push = pushBatch(left);
			await post(`${origin}/api/sync`, { watermark: 0, push }, token);
			left = left.slice(push.length);
		}
	};
	// A photo goes to a space the server has.
	await send(discoverChanges('en', names.en, {}).filter(({ kind }) => kind === 'base'));
	const folder = new URL('../src/lib/discover/pictures/', import.meta.url);
	const pictures = await Promise.all(
		readdirSync(folder)
			.filter((file) => file.endsWith('.webp'))
			.map(async (file) => {
				const bytes = readFileSync(new URL(file, folder));
				const id = createHash('sha256').update(bytes).digest('hex');
				const answer = await fetch(
					`${origin}/api/blobs/${DISCOVER}/${id}?size=${bytes.length}&offset=0`,
					{ method: 'POST', headers: { authorization: `Bearer ${token}` }, body: bytes }
				);
				if (!answer.ok) throw new Error(`${file}: ${answer.status} ${await answer.text()}`);
				const { ref } = (await answer.json()) as { ref: ImageRef };
				return [file.slice(0, -'.webp'.length), imagesValue([ref])] as const;
			})
	);
	const all = discoverChanges('en', names.en, Object.fromEntries(pictures));
	await send(all.filter(({ kind }) => kind !== 'base'));
}

if (!own) {
	const { createUser } = await import('../src/lib/server/auth/accounts.ts');
	const { issueEmailToken } = await import('../src/lib/server/auth/email-tokens.ts');
	const { getDatabase } = await import('../src/lib/server/db/client.ts');
	const { runMigrations } = await import('../src/lib/server/db/migrate.ts');

	const db = getDatabase();
	runMigrations(db);
	const user = await createUser(db, account.email, account.password);
	const origin = server.resolvedUrls!.local[0]!.replace(/\/$/u, '');
	await seed(origin);
	const login = await post(`${origin}/api/auth/login`, {
		...account,
		client: 'device',
		label: 'Examples'
	});
	const { token: device } = (await login.json()) as { token: string };
	await addExamples(origin, device);

	const { token } = issueEmailToken(db, user.id, 'login');
	console.log(`
  Sample data, gone when this stops.
  Signed in, once:  ${origin}/app/login/link?token=${token}
  Then:             ${account.email} / ${account.password}
`);
}
