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
	/** The parts an outside service failed, for the next run to retry. */
	failed?: ('species' | 'holidays')[];
	/** Each table's state as made, null while the making goes on. */
	tables: Record<string, string | null>;
	/** What a removal under way judged as made: what a run that finishes it compares with. */
	removing?: Record<string, Snapshot>;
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
	views: { id: string; name: string; type: string; config: ViewConfig }[];
};
type Condition = { op: string; value?: unknown };
export type ViewConfig = {
	source?: { table: string };
	filters?: Condition[];
	colors?: { when?: Condition }[];
};

export type Snapshot = {
	settings: Omit<Described, 'rows' | 'source'>;
	columns: string[];
	rows: unknown[][];
};

export const describeTables = async (call: Call, base: string) =>
	(await call('describe_base', { base })).tables as Described[];

async function rowsOf(call: Call, base: string, table: Described) {
	// Formulas move with the day: they are no sign the person touched anything.
	const formulas = new Set(
		table.fields.filter((field) => field.type === 'formula').map((field) => field.name)
	);
	const sql = `select * from "${table.name.replaceAll('"', '""')}" order by "_id"`;
	let columns: string[] = [];
	const rows: unknown[][] = [];
	for (let offset: number | null = 0; offset !== null;) {
		const page = (await call('query', { base, sql, offset })) as {
			columns: string[];
			rows: unknown[][];
			next: number | null;
		};
		const kept = (_: unknown, at: number) => !formulas.has(page.columns[at]!);
		columns = page.columns.filter(kept);
		rows.push(...page.rows.map((row) => row.filter(kept)));
		offset = page.next;
	}
	return { columns, rows };
}

/** A table's settings and rows. A source's rows change by themselves and are left out. */
export async function snapshotOf(call: Call, base: string, table: Described): Promise<Snapshot> {
	const { rows: _count, source, ...settings } = table;
	const read = source === undefined ? await rowsOf(call, base, table) : { columns: [], rows: [] };
	return { settings, ...read };
}

export const hashOf = ({ settings, rows }: Snapshot): string =>
	createHash('sha256')
		.update(JSON.stringify([settings, rows]))
		.digest('hex');

export const stateOf = async (call: Call, base: string, table: Described): Promise<string> =>
	hashOf(await snapshotOf(call, base, table));

const REFERENCE = /("(?:[^"]|"")*"(?:\."(?:[^"]|"")*")?)/u;

/** `now` is `before`, a formula naming what is gone reading NULL there. */
function same(before: unknown, now: unknown): boolean {
	if (before === now) return true;
	if (typeof before === 'string' && typeof now === 'string') {
		const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
		const pattern = before
			.split(REFERENCE)
			.map((part, at) => (at % 2 === 1 ? `(?:${escaped(part)}|NULL)` : escaped(part)))
			.join('');
		return new RegExp(`^${pattern}$`, 'u').test(now);
	}
	if (typeof before !== 'object' || typeof now !== 'object' || !before || !now) return false;
	const keys = Object.keys(before);
	return (
		keys.length === Object.keys(now).length &&
		keys.every((key) =>
			same((before as Record<string, unknown>)[key], (now as Record<string, unknown>)[key])
		)
	);
}

/** Whether a table differs from what it was only by what went with the `gone` tables. */
export function changedOnlyByRemoval(before: Snapshot, now: Snapshot, gone: Set<string>): boolean {
	const { settings, columns, rows } = structuredClone(before);
	const lost = new Set<string>();
	for (const field of settings.fields) {
		if (field.target === undefined || !gone.has(field.target)) continue;
		delete field.target;
		lost.add(field.name);
	}
	for (const { config } of settings.views) {
		if (config.source !== undefined && gone.has(config.source.table)) delete config.source;
	}
	const left = (names: string[], row: unknown[]) => row.filter((_, at) => !lost.has(names[at]!));
	return (
		same(settings, now.settings) &&
		JSON.stringify(rows.map((row) => left(columns, row))) ===
			JSON.stringify(now.rows.map((row) => left(now.columns, row)))
	);
}
