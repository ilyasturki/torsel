import { readFileSync } from 'node:fs';

import type { Call } from './client.ts';
import type { Lang, Table } from './data.ts';
import { SPACE, discover } from './data.ts';
import type { Described, Entry, Ledger } from './ledger.ts';
import { describeTables, readLedger, stateOf, writeLedger } from './ledger.ts';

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
};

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
		if (!earlier.done) {
			throw new Error(
				`"${spec.space}" was left half made by a run that stopped: delete that space in Torsel, then run again`
			);
		}
		if (earlier.partlyRemoved) {
			throw new Error(
				`part of "${spec.space}" was removed and the rest kept: delete the tables it left in Torsel, then run again`
			);
		}
		return { already: true, waiting: null, problems: [] };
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
	const problems: string[] = [];
	const mine = (id: string) => {
		entry.tables[id] = null;
		save();
	};

	const tables = async (): Promise<Map<string, ListedTable>> => {
		const found = (await listBases(call)).find((item) => item.id === base);
		return new Map(found!.tables.map((table) => [table.name, table]));
	};

	const fill = async (table: Table) => {
		const { added } = (await call('add_rows', {
			base,
			table: table.name,
			rows: table.rows.slice(0, 500)
		})) as { added: string[] };
		if (table.rows.length > 500) throw new Error(`${table.name} has over 500 rows`);
		if (table.pictures === undefined) return;
		const updates = [];
		for (const [index, row] of table.rows.entries()) {
			const file = table.pictures.files[Object.values(row)[0] as string];
			if (file === undefined) continue;
			updates.push({
				id: added[index],
				values: { [table.pictures.field]: await upload(call, base, file) }
			});
		}
		await call('update_rows', { base, table: table.name, updates });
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
		let first = views.find((made) => made.name === table.first)?.name;
		for (const view of table.views) {
			const builtIn = view.type === 'grid' || view.type === 'entry';
			// Grid and Entry come with the table, named in the server's language.
			const there = views.find((made) =>
				builtIn ? made.type === view.type : made.name === view.name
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

	const { places, assistant, suggestions, source } = spec;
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

	let waiting: string | null = null;
	if (outside.species !== false)
		try {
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
			if (!service.approved) waiting = service.id;
		} catch (error) {
			problems.push(String(error));
		}

	try {
		await call('connect_source', { base, ...source, url: outside.holidays ?? source.url });
		mine((await tables()).get(source.name)!.id);
	} catch (error) {
		problems.push(String(error));
	}

	return { already: false, waiting, problems };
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
	connected: string | null;
};

/** Takes out what `make` made and the person has left as it was, deciding it all before writing. */
export async function remove(call: Call, { record }: Pick<Options, 'record'>): Promise<Removed> {
	const ledger = readLedger(record);
	const own = ownOf(await listBases(call));
	const states = new Map(Object.values(ledger).flatMap((entry) => Object.entries(entry.tables)));
	const spaces = own.filter(
		(base) => ledger[base.id] !== undefined || base.tables.some((table) => states.has(table.id))
	);

	const found: { base: string; table: Described; keep: boolean }[] = [];
	for (const base of spaces) {
		for (const table of await describeTables(call, base.id)) {
			// A table moved to another space is one the person put to use.
			const asMade =
				ledger[base.id] !== undefined &&
				states.get(table.id) === (await stateOf(call, base.id, table));
			found.push({ base: base.id, table, keep: !asMade });
		}
	}
	// What a kept table links to or computes from stays with it.
	const reads = ({ fields }: Described, name: string) =>
		fields.some((field) => field.target === name || field.formula?.includes(`"${name}"`));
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
	let emptied = false;
	let count = own.length;

	for (const { base, table } of gone) {
		await call('delete', { base, id: table.id });
		for (const entry of Object.values(ledger)) delete entry.tables[table.id];
	}
	for (const entry of Object.values(ledger)) {
		if (gone.length > 0 && kept.some((item) => item.table.id in entry.tables)) {
			entry.partlyRemoved = true;
		}
	}
	for (const base of spaces) {
		if (ledger[base.id] === undefined || found.some((item) => item.base === base.id && item.keep)) {
			continue;
		}
		if (count === 1) {
			emptied = true;
			continue;
		}
		await call('delete', { id: base.id });
		delete ledger[base.id];
		count -= 1;
	}
	writeLedger(record, ledger);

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
		connected: connected?.name ?? null
	};
}
