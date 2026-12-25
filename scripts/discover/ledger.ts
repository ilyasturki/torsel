import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { Call } from './client.ts';
import type { Lang } from './data.ts';

/** What `make` created in one space, by id: all that `remove` may touch. */
export type Entry = {
	lang: Lang;
	done: boolean;
	partlyRemoved?: boolean;
	/** The connected service `make` set up itself. */
	service?: string;
	/** Each table's state as made, null while the making goes on. */
	tables: Record<string, string | null>;
};

/** By space id. */
export type Ledger = Record<string, Entry>;

export function readLedger(file: string): Ledger {
	try {
		return JSON.parse(readFileSync(file, 'utf8')) as Ledger;
	} catch (error) {
		if ((error as { code?: string }).code === 'ENOENT') return {};
		throw error;
	}
}

export function writeLedger(file: string, ledger: Ledger): void {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(`${file}.tmp`, JSON.stringify(ledger, null, '\t'));
	renameSync(`${file}.tmp`, file);
}

export type Field = {
	id: string;
	name: string;
	type: string;
	target?: string;
	formula?: string;
	lookup?: { provider: string };
};
export type Described = {
	id: string;
	name: string;
	rows: number;
	source?: string;
	fields: Field[];
	views: { id: string; name: string; type: string }[];
};

export const describeTables = async (call: Call, base: string) =>
	(await call('describe_base', { base })).tables as Described[];

async function rowsOf(call: Call, base: string, table: Described): Promise<unknown[]> {
	// Formulas move with the day: they are no sign the person touched anything.
	const formulas = new Set(
		table.fields.filter((field) => field.type === 'formula').map((field) => field.name)
	);
	const sql = `select * from "${table.name.replaceAll('"', '""')}" order by "_id"`;
	const rows = [];
	for (let offset: number | null = 0; offset !== null;) {
		const page = (await call('query', { base, sql, offset })) as {
			columns: string[];
			rows: unknown[][];
			next: number | null;
		};
		rows.push(...page.rows.map((row) => row.filter((_, at) => !formulas.has(page.columns[at]!))));
		offset = page.next;
	}
	return rows;
}

/** A table's settings and rows in one hash. A source's rows change by themselves and are left out. */
export async function stateOf(call: Call, base: string, table: Described): Promise<string> {
	const { rows: _count, source, ...settings } = table;
	const rows = source === undefined ? await rowsOf(call, base, table) : [];
	return createHash('sha256')
		.update(JSON.stringify([settings, rows]))
		.digest('hex');
}
