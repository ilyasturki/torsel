import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { mcp } from './discover/client.ts';
import { make, remove } from './discover/make.ts';

const USAGE = `TORSEL_TOKEN=ts_… bun run discover <server address> [--lang fr] [--remove]

The token is a read and write one, from Settings, Agents (MCP). What it makes is remembered
in the record file: --remove needs it.

--remove keeps what you added to or changed, and what anything of yours reads. It does not
look at sharing or published views: a table you only shared, or published a view of, is
removed, and that access with it. A removed table can be restored in Torsel. A removal
that stopped half way is finished by running it again.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { lang: { type: 'string', default: 'en' }, remove: { type: 'boolean' } }
});
const [server] = positionals;
const token = process.env.TORSEL_TOKEN;
const { lang } = values;

if (server === undefined || !token || (lang !== 'en' && lang !== 'fr')) {
	console.error(USAGE);
	process.exit(2);
}

const call = mcp(server.replace(/\/$/u, ''), token);
const state = process.env.XDG_STATE_HOME || join(homedir(), '.local/state');
const record = join(state, 'torsel/discover.json');

if (values.remove) {
	const { removed, kept, emptied, renamed, connected } = await remove(call, { record });
	if (removed.length > 0) console.log(`Removed: ${removed.join(', ')}`);
	else if (kept.length === 0) console.log(`Nothing to remove, going by ${record}.`);
	if (kept.length > 0) {
		console.log(`Left, as yours or changed by you, or read by one that is: ${kept.join(', ')}`);
	}
	if (emptied) console.log('The space stays, empty: it is your only one.');
	if (renamed !== null) console.log(`The ${renamed} space stays: you renamed it.`);
	if (connected !== null) console.log(`Remove the ${connected} connection in Torsel, Settings.`);
} else {
	try {
		const { already, waiting, approve, problems } = await make(call, lang, { record });
		console.log(already ? 'Already there, nothing changed.' : 'Made.');
		if (approve.length > 0) {
			const service = waiting === null ? '' : ', and the connected service in Settings';
			console.log(
				`Approve ${approve.join(' and ')} in Torsel, in the assistant conversation named after your token${service}, then run this again.`
			);
		} else if (waiting !== null) console.log('Approve the connected service in Torsel, Settings.');
		for (const problem of problems) console.error(problem);
		if (problems.length > 0) process.exitCode = 1;
	} catch (error) {
		console.error((error as Error).message);
		process.exitCode = 1;
	}
}
