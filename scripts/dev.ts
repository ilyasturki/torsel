import { mkdtempSync, rmSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { createServer } from 'vite';

import { approveCards, mcp, post } from './discover/client.ts';
import { make } from './discover/make.ts';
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
		label: 'Discover'
	});
	const { token: device } = (await login.json()) as { token: string };
	const { waiting, problems } = await make(mcp(origin, device), 'en', {
		record: join(work, 'discover.json'),
		approve: () => approveCards(origin, device)
	});
	if (waiting !== null) {
		const approval = await fetch(`${origin}/api/connectors/${waiting}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${device}` },
			body: JSON.stringify({ approve: 1 })
		});
		if (!approval.ok) problems.push(`connection not approved: ${approval.status}`);
	}
	for (const problem of problems) console.warn(problem);

	const { token } = issueEmailToken(db, user.id, 'login');
	console.log(`
  Sample data, gone when this stops.
  Signed in, once:  ${origin}/app/login/link?token=${token}
  Then:             ${account.email} / ${account.password}
`);
}
