import { parseArgs } from 'node:util';

import { mcp } from './discover/client.ts';
import { make, remove } from './discover/make.ts';

const USAGE = `TORSEL_TOKEN=ts_… bun run discover <server address> [--lang fr] [--remove]

The token is a read and write one, from Settings, Agents (MCP).`;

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

if (values.remove) {
	const { removed, kept, connected } = await remove(call);
	console.log(removed.length === 0 ? 'Nothing to remove.' : `Removed: ${removed.join(', ')}`);
	if (kept.length > 0) console.log(`Kept, with their space: ${kept.join(', ')}`);
	if (connected !== null) console.log(`Remove the ${connected} connection in Torsel, Settings.`);
} else {
	const { already, waiting, problems } = await make(call, lang);
	console.log(already ? 'Already there, nothing changed.' : 'Made.');
	if (waiting !== null) console.log('Approve the connected service in Torsel, Settings.');
	for (const problem of problems) console.error(problem);
	if (problems.length > 0) process.exitCode = 1;
}
