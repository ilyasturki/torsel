import { createInterface } from 'node:readline/promises';

import {
	createUser,
	deleteUser,
	emailProblem,
	findUserByEmail,
	listUsers,
	revokeOtherTokens
} from '../src/lib/server/auth/accounts.ts';
import { getDatabase } from '../src/lib/server/db/client.ts';
import { databasePath } from '../src/lib/server/db/config.ts';
import { runMigrations } from '../src/lib/server/db/migrate.ts';

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

function usage(): never {
	fail(
		[
			'usage:',
			'  account create <email>            create an account, which signs in by emailed code',
			'  account list                      list accounts',
			'  account revoke <email>            sign an account out everywhere, for a lost device',
			'  account delete <email> [--yes]    delete an account and every credential it owns',
			'',
			'  --yes           confirm a delete with no terminal to ask at, for a script'
		].join('\n')
	);
}

const db = getDatabase();

runMigrations(db);

const argv = process.argv.slice(2);
const assumeYes = argv.includes('--yes');
const [command, argument] = argv.filter((value) => !value.startsWith('--'));

if (command === 'create') {
	if (argument === undefined) {
		usage();
	}

	const problem = emailProblem(argument);
	if (problem !== undefined) {
		fail(problem);
	}
	if (findUserByEmail(db, argument) !== undefined) {
		fail(`${argument} already has an account`);
	}

	const user = createUser(db, argument);
	console.log(`created ${user.email} (${user.id}) in ${databasePath}`);
} else if (command === 'list') {
	const users = listUsers(db);

	if (users.length === 0) {
		console.log(`no accounts in ${databasePath}`);
	} else {
		for (const user of users) {
			console.log(`${user.email}  ${user.id}  created ${user.createdAt.toISOString()}`);
		}
	}
} else if (command === 'revoke') {
	if (argument === undefined) {
		usage();
	}

	const user = findUserByEmail(db, argument);
	if (user === undefined) {
		fail(`no account for ${argument}`);
	}

	console.log(`revoked ${revokeOtherTokens(db, user.id, null)} credentials of ${user.email}`);
} else if (command === 'delete') {
	if (argument === undefined) {
		usage();
	}

	const user = findUserByEmail(db, argument);
	if (user === undefined) {
		fail(`no account for ${argument}`);
	}

	if (process.stdin.isTTY) {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		const confirmation = await rl.question(`retype ${user.email} to confirm deletion: `);
		rl.close();

		if (confirmation.trim().toLowerCase() !== user.email) {
			fail('not confirmed, nothing deleted');
		}
	} else if (!assumeYes) {
		fail(`refusing to delete ${user.email} with no terminal to confirm at; pass --yes to mean it`);
	}

	deleteUser(db, user.email);
	console.log(`deleted ${user.email} and every credential it owned`);
} else {
	usage();
}
