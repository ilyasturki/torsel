import { readFileSync } from 'node:fs';

import type { Call } from './client.ts';
import type { Lang, Table } from './data.ts';
import { SPACE, discover } from './data.ts';

type ListedTable = {
	id: string;
	name: string;
	rows: number;
	fields: { name: string }[];
	views: { name: string; type: string }[];
};
type ListedBase = { id: string; name: string; shared?: unknown; tables: ListedTable[] };
type Service = { id: string; name: string; url: string; approved: boolean };

export type Made = {
	already: boolean;
	/** The connected service still waiting for the person's yes. */
	waiting: string | null;
	problems: string[];
};

const listBases = async (call: Call) => (await call('list_bases', {})).bases as ListedBase[];

const spaceIn = (bases: ListedBase[]) =>
	bases.find((base) => base.shared === undefined && Object.values(SPACE).includes(base.name));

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

/** What it reads outside the server, which a test stands in for. */
export type Outside = { holidays?: string; species?: boolean };

export async function make(call: Call, lang: Lang, outside: Outside = {}): Promise<Made> {
	const spec = discover(lang);
	const problems: string[] = [];
	let found = spaceIn(await listBases(call));
	if (found !== undefined && found.name !== spec.space) {
		throw new Error(`"${found.name}" is already there in the other language: remove it first`);
	}
	if (found?.tables.some((table) => table.name === spec.source.name)) {
		return { already: true, waiting: null, problems };
	}
	const base =
		found?.id ?? ((await call('create_base', { name: spec.space })) as { id: string }).id;

	const tables = async (): Promise<Map<string, ListedTable>> => {
		found = (await listBases(call)).find((item) => item.id === base);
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

	const before = await tables();
	for (const { name, fields } of spec.tables) {
		if (!before.has(name)) await call('create_table', { base, name, fields });
	}
	// Linked rows are named by title: the tables a link points to are filled first.
	for (const table of spec.tables) {
		if (!before.get(table.name)?.rows) await fill(table);
	}

	const filled = await tables();
	for (const table of spec.tables) {
		for (const field of table.computed ?? []) {
			if (filled.get(table.name)!.fields.some((made) => made.name === field.name)) continue;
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
			service ??= {
				...((await call('connect_service', suggestions.service)) as { id: string }),
				approved: false
			};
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
		if (!(await tables()).has(source.name)) {
			await call('connect_source', { base, ...source, url: outside.holidays ?? source.url });
		}
	} catch (error) {
		problems.push(String(error));
	}

	return { already: false, waiting, problems };
}

function unlessUnchanged(error: Error): void {
	if (!error.message.includes('nothing was changed')) throw error;
}

/** Takes out what `make` made. A table the person added to the space stays, and the space with it. */
export async function remove(call: Call): Promise<{ removed: string[]; kept: string[] }> {
	const space = spaceIn(await listBases(call));
	const specs = (['en', 'fr'] as const).map((lang) => discover(lang));
	const made = specs.flatMap((spec) => [...spec.tables.map((t) => t.name), spec.source.name]);
	const removed: string[] = [];
	const kept: string[] = [];
	for (const table of space?.tables ?? []) {
		if (!made.includes(table.name)) {
			kept.push(table.name);
			continue;
		}
		await call('delete', { base: space!.id, id: table.id });
		removed.push(table.name);
	}
	if (space !== undefined && kept.length === 0) await call('delete', { id: space.id });

	const { services } = (await call('list_services', {})) as { services: Service[] };
	for (const { service } of specs.map((spec) => spec.suggestions)) {
		const found = services.find((one) => one.name === service.name && one.url === service.url);
		// A token only asks: the person confirms on the card this leaves.
		if (found !== undefined) await call('remove_service', { id: found.id });
	}
	return { removed, kept };
}
