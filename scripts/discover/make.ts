import { readFileSync } from 'node:fs';

import type { Call, Client, Fill } from './client.ts';
import type { Lang, Table } from './data.ts';
import { SPACE, discover } from './data.ts';
import type { Described, Entry, Ledger, Snapshot } from './ledger.ts';
import {
	changedOnlyByRemoval,
	describeTables,
	hashOf,
	readLedger,
	snapshotOf,
	stateOf,
	writeLedger
} from './ledger.ts';

type ListedTable = {
	id: string;
	name: string;
	rows: number;
	fields: { name: string }[];
	views: { name: string; type: string }[];
};
type ListedBase = { id: string; name: string; shared?: unknown; tables: ListedTable[] };
type Service = { id: string; name: string; approved: boolean };

export type Made = {
	already: boolean;
	/** The connected service still waiting for the person's yes. */
	waiting: string | null;
	/** The hosts whose addresses wait for the person's yes on a card. */
	held: string[];
	problems: string[];
};

const listBases = async (call: Call) => (await call('list_bases', {})).bases as ListedBase[];

const ownOf = (bases: ListedBase[]) => bases.filter((base) => base.shared === undefined);

async function upload(call: Call, base: string, file: string): Promise<string> {
	const bytes = readFileSync(new URL(`pictures/${file}.webp`, import.meta.url));
	const { upload_url } = await call('add_photo', { base, type: 'image/webp', size: bytes.length });
	const answer = await fetch(upload_url as string, {
		method: 'PUT',
		headers: { 'content-type': 'image/webp' },
		body: bytes
	});
	if (!answer.ok) throw new Error(`picture ${file}: ${answer.status} ${await answer.text()}`);
	return ((await answer.json()) as { id: string }).id;
}

export type Options = {
	/** The file that remembers what was made, for `remove`. */
	record: string;
	/** What it reads outside the server, which a test stands in for. */
	holidays?: string;
	species?: boolean;
	/** Says yes on the cards that wait, for a caller signed in as the account's owner. */
	approve?: () => Promise<void>;
};

/** Runs a step the server may hold back until the person says yes to the address it calls. */
async function allowed<T>(step: () => Promise<T>, { approve }: Options): Promise<T> {
	try {
		return await step();
	} catch (error) {
		if (approve === undefined || !isHeld(error)) throw error;
		await approve();
		return step();
	}
}

const isHeld = (error: unknown) => String(error).includes('a card in Torsel asks them first');

function note(error: unknown, url: string, { held, problems }: Made): void {
	if (isHeld(error)) held.push(new URL(url).host);
	else problems.push(String(error));
}

/** Makes the space, or nothing: it only ever writes into one it created itself. */
export async function make(call: Call, lang: Lang, options: Options): Promise<Made> {
	const spec = discover(lang);
	const ledger = readLedger(options.record);
	const own = ownOf(await listBases(call));

	const there = new Set(own.flatMap((base) => base.tables.map((table) => table.id)));
	const earlier = Object.values(ledger).find((entry) =>
		Object.keys(entry.tables).some((id) => there.has(id))
	);
	if (earlier !== undefined) {
		if (earlier.lang !== lang) {
			throw new Error('it is already there in the other language: remove it first');
		}
		if (!earlier.done && !earlier.partlyRemoved && earlier.removing === undefined) {
			throw new Error(
				`"${spec.space}" was left half made by a run that stopped: run again with --remove, then run again`
			);
		}
		if (earlier.removing !== undefined) {
			throw new Error(
				`the removal of "${spec.space}" stopped half way: run again with --remove to finish it`
			);
		}
		if (earlier.partlyRemoved) {
			throw new Error(
				`part of "${spec.space}" was removed and the rest kept: delete the tables it left in Torsel, then run again`
			);
		}
		if (Object.keys(earlier.tables).some((id) => !there.has(id))) {
			throw new Error(
				`some tables of "${spec.space}" are missing: restore them in Torsel, or run with --remove and delete what it leaves, then run again`
			);
		}
		if (earlier.failed === undefined) {
			return { already: true, waiting: null, held: [], problems: [] };
		}
		const [base] = Object.entries(ledger).find(([, entry]) => entry === earlier)!;
		return retry(call, spec, base, earlier, () => writeLedger(options.record, ledger), options);
	}

	const empty = own.find(
		(base) => ledger[base.id] !== undefined && base.name === spec.space && base.tables.length === 0
	);
	const taken = own.find((base) => base !== empty && Object.values(SPACE).includes(base.name));
	if (taken !== undefined) {
		throw new Error(
			`a space named "${taken.name}" is already there, which this script did not make as it is now: rename it, then run again. Nothing was changed.`
		);
	}
	const base =
		empty?.id ?? ((await call('create_base', { name: spec.space })) as { id: string }).id;
	const entry: Entry = { lang, done: false, tables: {} };
	ledger[base] = entry;
	const save = () => writeLedger(options.record, ledger);
	save();

	try {
		const made = await build(call, spec, base, entry, save, options);
		for (const table of await describeTables(call, base)) {
			if (table.id in entry.tables) entry.tables[table.id] = await stateOf(call, base, table);
		}
		entry.done = true;
		save();
		return made;
	} catch (error) {
		await undo(call, base, ledger, empty === undefined && own.length > 0).catch(console.warn);
		save();
		throw error;
	}
}

async function undo(call: Call, base: string, ledger: Ledger, dropSpace: boolean) {
	const entry = ledger[base]!;
	const tables = (await listBases(call)).find((item) => item.id === base)?.tables ?? [];
	for (const table of tables) {
		if (table.id in entry.tables) await call('delete', { base, id: table.id });
	}
	if (dropSpace && tables.every((table) => table.id in entry.tables)) {
		await call('delete', { id: base });
		delete ledger[base];
	} else entry.tables = {};
}

async function build(
	call: Call,
	spec: ReturnType<typeof discover>,
	base: string,
	entry: Entry,
	save: () => void,
	outside: Options
): Promise<Made> {
	const made: Made = { already: false, waiting: null, held: [], problems: [] };
	const mine = (id: string) => {
		entry.tables[id] = null;
		save();
	};

	const tables = async (): Promise<Map<string, ListedTable>> => {
		const found = (await listBases(call)).find((item) => item.id === base);
		return new Map(found!.tables.map((table) => [table.name, table]));
	};

	const fill = async (table: Table) => {
		if (table.rows.length > 500) throw new Error(`${table.name} has over 500 rows`);
		// Pictures go up first: a rerun leaves a table with rows as it is.
		const rows = [];
		for (const row of table.rows) {
			const file = table.pictures?.files[Object.values(row)[0] as string];
			rows.push(
				file === undefined
					? row
					: { ...row, [table.pictures!.field]: await upload(call, base, file) }
			);
		}
		await call('add_rows', { base, table: table.name, rows });
	};

	for (const { name, fields } of spec.tables) {
		mine(((await call('create_table', { base, name, fields })) as { id: string }).id);
	}
	// Linked rows are named by title: the tables a link points to are filled first.
	for (const table of spec.tables) await fill(table);

	for (const table of spec.tables) {
		for (const field of table.computed ?? []) {
			await call('add_field', { base, table: table.name, ...field });
		}
	}

	const shaped = await tables();
	for (const table of spec.tables) {
		const { views } = shaped.get(table.name)!;
		let first = views.find((one) => one.name === table.first)?.name;
		for (const view of table.views) {
			const builtIn = view.type === 'grid' || view.type === 'entry';
			// Grid and Entry come with the table, named in the server's language.
			const there = views.find((one) =>
				builtIn ? one.type === view.type : one.name === view.name
			);
			if (there === undefined) {
				await call('create_view', { base, table: table.name, ...view });
				if (view.name === table.first) first = view.name;
			} else {
				await call('update_view', {
					base,
					table: table.name,
					view: there.name,
					config: view.config
				}).catch(unlessUnchanged);
			}
		}
		if (first !== undefined) {
			await call('move', { base, table: table.name, view: first, position: 1 });
		}
	}

	const { tables: described } = (await call('describe_base', { base })) as {
		tables: { name: string; views: { id: string; type: string }[] }[];
	};
	for (const table of spec.tables.filter((one) => one.noForm)) {
		const form = described
			.find((one) => one.name === table.name)!
			.views.find((view) => view.type === 'entry');
		if (form !== undefined) await call('delete', { base, id: form.id });
	}

	const { places, assistant } = spec;
	const near = { near: '48.877,2.341', nearName: 'Paris 9e' };
	await call('update_field', {
		base,
		table: places.table,
		field: places.address,
		lookup: { provider: 'address', ...near }
	}).catch(unlessUnchanged);
	await call('update_field', {
		base,
		table: places.table,
		field: places.field,
		lookup: { provider: 'places', ...near, fields: { address: places.address } }
	}).catch(unlessUnchanged);
	await call('update_field', {
		base,
		table: assistant.table,
		field: assistant.field,
		fill: { prompt: assistant.prompt, new_rows: false }
	}).catch(unlessUnchanged);

	const failed: NonNullable<Entry['failed']> = [];
	if (outside.species !== false)
		try {
			made.waiting = await allowed(() => suggest(call, spec, base, entry), outside);
		} catch (error) {
			note(error, spec.suggestions.service.url, made);
			failed.push('species');
		}

	try {
		mine(await allowed(() => connectHolidays(call, spec, base, outside), outside));
	} catch (error) {
		note(error, outside.holidays ?? spec.source.url, made);
		failed.push('holidays');
	}
	if (failed.length > 0) entry.failed = failed;

	return made;
}

/** Sets the suggestions of the plants up; the service still waiting for a yes, if it is. */
async function suggest(
	call: Call,
	{ suggestions }: ReturnType<typeof discover>,
	base: string,
	entry: Entry
): Promise<string | null> {
	const { services } = (await call('list_services', {})) as { services: Service[] };
	let service: { id: string; approved: boolean } | undefined = services.find(
		(made) => made.name === suggestions.service.name
	);
	if (service === undefined) {
		const { id } = (await call('connect_service', suggestions.service)) as { id: string };
		service = { id, approved: false };
		entry.service = id;
	}
	await call('update_field', {
		base,
		table: suggestions.table,
		field: suggestions.field,
		lookup: { provider: service.id, fields: { [suggestions.fill]: suggestions.fill } }
	}).catch(unlessUnchanged);
	return service.approved ? null : service.id;
}

/** The id of the holidays table. */
async function connectHolidays(
	call: Call,
	{ source }: ReturnType<typeof discover>,
	base: string,
	{ holidays }: Options
): Promise<string> {
	await call('connect_source', { base, ...source, url: holidays ?? source.url });
	const found = (await listBases(call)).find((item) => item.id === base);
	return found!.tables.find((table) => table.name === source.name)!.id;
}

/** A table the person changed since it was made stays theirs, and keeps the state it was made in. */
async function retry(
	call: Call,
	spec: ReturnType<typeof discover>,
	base: string,
	entry: Entry,
	save: () => void,
	options: Options
): Promise<Made> {
	const made: Made = { already: false, waiting: null, held: [], problems: [] };
	const failed: NonNullable<Entry['failed']> = [];
	const stateNow = async (name: string) => {
		const table = (await describeTables(call, base)).find((one) => one.name === name);
		return table && { id: table.id, state: await stateOf(call, base, table) };
	};
	for (const part of entry.failed!) {
		try {
			if (part === 'holidays') {
				const id = await allowed(() => connectHolidays(call, spec, base, options), options);
				entry.tables[id] = null;
				save();
				entry.tables[id] = (await stateNow(spec.source.name))!.state;
			} else if (options.species === false) {
				failed.push(part);
			} else {
				const before = await stateNow(spec.suggestions.table);
				if (before === undefined || entry.tables[before.id] !== before.state) {
					throw new Error(
						`"${spec.suggestions.table}" changed since it was made: set its suggestions up in Torsel`
					);
				}
				made.waiting = await allowed(() => suggest(call, spec, base, entry), options);
				entry.tables[before.id] = (await stateNow(spec.suggestions.table))!.state;
			}
		} catch (error) {
			const url =
				part === 'species' ? spec.suggestions.service.url : (options.holidays ?? spec.source.url);
			note(error, url, made);
			failed.push(part);
		}
		save();
	}
	if (failed.length > 0) entry.failed = failed;
	else delete entry.failed;
	save();
	return made;
}

function unlessUnchanged(error: Error): void {
	if (!error.message.includes('nothing was changed')) throw error;
}

export type Removed = {
	removed: string[];
	/** Left as it is: the person's, or ours that they added to or changed, or that one of those reads. */
	kept: string[];
	/** The space stays, empty, as an account keeps at least one. */
	emptied: boolean;
	/** The space stays, under the name the person gave it. */
	renamed: string | null;
	connected: string | null;
};

/** What a kept table links to, computes from, filters by or takes choices from stays with it. */
function reads({ fields, views }: Described, name: string): boolean {
	const quoted = `"${name.replaceAll('"', '""')}"`;
	const names = (formula: unknown) => typeof formula === 'string' && formula.includes(quoted);
	return (
		fields.some((field) => field.target === name || names(field.formula)) ||
		views.some(
			({ config }) =>
				config.source?.table === name ||
				[...(config.filters ?? []), ...(config.colors ?? []).map((rule) => rule.when)].some(
					(condition) => condition?.op === 'formula' && names(condition.value)
				)
		)
	);
}

/** The instructions `make` gave the assistant are on the fields it gave them to, and no others. */
function filledAsMade(table: Described, filled: Map<string, Fill>, lang: Lang): boolean {
	const { assistant } = discover(lang);
	return table.fields.every((field) => {
		const fill = filled.get(field.id);
		if (table.name !== assistant.table || field.name !== assistant.field) return fill === undefined;
		return fill?.prompt === assistant.prompt && !fill.web && !fill.new_rows;
	});
}

/** A run that was killed hashed nothing: what it can't have written is what marks the person's. */
function halfMade({ name, fields, views }: Described, now: Snapshot, lang: Lang): boolean {
	const { tables, source } = discover(lang);
	if (name === source.name) return true;
	const spec = tables.find((table) => table.name === name);
	if (spec === undefined) return false;
	const known = [...spec.fields, ...(spec.computed ?? [])].map((field) => field.name);
	const named = spec.views.map((view) => view.name);
	return (
		fields.every((field) => known.includes(field.name)) &&
		views.every(
			(view) => view.type === 'grid' || view.type === 'entry' || named.includes(view.name)
		) &&
		now.rows.length <= spec.rows.length &&
		spec.fields
			.filter((field) => field.type === 'text')
			.every((field) => {
				const written = new Set<unknown>(spec.rows.map((row) => row[field.name]));
				const at = now.columns.indexOf(field.name);
				return now.rows.every((row) => !row[at] || written.has(row[at]));
			})
	);
}

/** Sharing and published views are not looked at: a token can't list them. */
export async function remove(call: Client, { record }: Pick<Options, 'record'>): Promise<Removed> {
	const ledger = readLedger(record);
	const own = ownOf(await listBases(call));
	const states = new Map(Object.values(ledger).flatMap((entry) => Object.entries(entry.tables)));
	const interrupted = new Map(
		Object.values(ledger).flatMap((entry) => Object.entries(entry.removing ?? {}))
	);

	// Every space: what reads a table of ours may be anywhere.
	const described: { base: string; table: Described }[] = [];
	for (const { id } of own) {
		for (const table of await describeTables(call, id)) described.push({ base: id, table });
	}
	const there = new Set(described.map((item) => item.table.id));
	const gonesBefore = new Set(
		[...interrupted].filter(([id]) => !there.has(id)).map(([, was]) => was.settings.name)
	);

	const fills = new Map<string, Map<string, Fill>>();
	const found: { base: string; table: Described; keep: boolean; was?: Snapshot }[] = [];
	for (const { base, table } of described) {
		const entry = ledger[base];
		// A table moved to another space is one the person put to use.
		if (entry === undefined || !states.has(table.id)) {
			found.push({ base, table, keep: true });
			continue;
		}
		const now = await snapshotOf(call, base, table);
		const before = interrupted.get(table.id);
		if (!fills.has(base)) fills.set(base, await call.filled(base));
		const asMade =
			(states.get(table.id) === hashOf(now) ||
				(before !== undefined && changedOnlyByRemoval(before, now, gonesBefore)) ||
				(!entry.done && halfMade(table, now, entry.lang))) &&
			(filledAsMade(table, fills.get(base)!, entry.lang) ||
				(!entry.done && table.fields.every((field) => !fills.get(base)!.has(field.id))));
		// A second interruption compares with the first judgement: what was gone then still is.
		found.push({ base, table, keep: !asMade, was: before ?? now });
	}
	for (let grew = true; grew;) {
		grew = false;
		for (const item of found) {
			if (item.keep || !found.some((one) => one.keep && reads(one.table, item.table.name))) {
				continue;
			}
			item.keep = grew = true;
		}
	}

	const gone = found.filter((item) => !item.keep);
	const kept = found.filter(
		(item) => item.keep && (ledger[item.base] !== undefined || states.has(item.table.id))
	);
	const services = Object.values(ledger).map((entry) => entry.service);
	const save = () => writeLedger(record, ledger);

	// Written before the first deletion, so that a run cut short can be finished.
	for (const [base, entry] of Object.entries(ledger)) {
		const mine = gone.filter((item) => item.base === base);
		if (mine.length === 0) continue;
		entry.removing = {
			...entry.removing,
			...Object.fromEntries(mine.map((item) => [item.table.id, item.was!]))
		};
	}
	save();
	for (const { base, table } of gone) {
		await call('delete', { base, id: table.id });
		for (const entry of Object.values(ledger)) delete entry.tables[table.id];
		save();
	}
	for (const [base, entry] of Object.entries(ledger)) {
		// Another account's token sees none of this entry's space, nor of its tables.
		const seen =
			own.some(({ id }) => id === base) || Object.keys(entry.tables).some((id) => there.has(id));
		if (!seen) continue;
		for (const id of Object.keys(entry.tables)) if (!there.has(id)) delete entry.tables[id];
		const removedSome = !entry.done || gone.length > 0 || entry.removing !== undefined;
		if (removedSome && kept.some((item) => item.table.id in entry.tables)) {
			entry.partlyRemoved = true;
		}
		delete entry.removing;
	}
	save();

	let emptied = false;
	let renamed: string | null = null;
	let count = own.length;
	for (const base of own) {
		const entry = ledger[base.id];
		if (entry === undefined || found.some((item) => item.base === base.id && item.keep)) continue;
		if (base.name !== SPACE[entry.lang]) {
			renamed = base.name;
			continue;
		}
		if (count === 1) {
			emptied = true;
			continue;
		}
		await call('delete', { id: base.id });
		delete ledger[base.id];
		save();
		count -= 1;
	}

	// A token can't remove a connected service, only ask: the person does it in Settings.
	const used = new Set(
		found
			.filter((item) => item.keep)
			.flatMap((item) => item.table.fields.map((field) => field.lookup?.provider))
	);
	const connected = ((await call('list_services', {})) as { services: Service[] }).services.find(
		(one) => services.includes(one.id) && !used.has(one.id)
	);
	return {
		removed: gone.map((item) => item.table.name),
		kept: kept.map((item) => item.table.name),
		emptied,
		renamed,
		connected: connected?.name ?? null
	};
}
