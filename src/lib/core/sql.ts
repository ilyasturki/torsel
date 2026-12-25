import type { Rollup } from './formula.ts';
import { BARE_AGGREGATE, FormulaError, isOneExpression, rollupsOf } from './formula.ts';
import { isSqlName } from './ids.ts';
import type { FieldDef, Rec, Value } from './model.ts';
import { CREATED, isDeleted, isNumeric } from './model.ts';
import { INTERRUPTED } from './patience.ts';
import { isSharedBase } from './shared.ts';
import type { Workspace } from './workspace.ts';

export type SqlValue = string | number | null;

export type SqlRow = Record<string, SqlValue>;

export interface Engine {
	exec(sql: string, bind?: SqlValue[]): void;
	all(sql: string, bind?: SqlValue[]): SqlRow[];
	/** Steps through the rows until `take` returns false; the statement's column names. */
	each(sql: string, take: (row: SqlValue[]) => boolean): string[];
	/** Runs what isn't a stored text's doing, free of every limit. */
	free<T>(run: () => T): T;
	/** Runs statements that share these limits, in place of each having the engine's. */
	within<T>(limits: { ms: number; length: number }, run: () => T): T;
}

export function quote(name: string): string {
	return `"${name.replaceAll('"', '""')}"`;
}

function affinity(field: FieldDef): string {
	if (isNumeric(field.type)) {
		return 'REAL';
	}
	return field.type === 'check' ? 'INTEGER' : 'TEXT';
}

export function storageValue(field: FieldDef, value: Value | undefined): SqlValue {
	if (value === undefined || value === null) {
		return null;
	}
	if (field.type === 'check') {
		return value === true ? 1 : 0;
	}
	if (typeof value === 'number') {
		return Number.isFinite(value) ? value : null;
	}
	if (typeof value === 'string') {
		return value;
	}
	return typeof value === 'boolean' ? (value ? 1 : 0) : JSON.stringify(value);
}

function stored(fields: FieldDef[]): FieldDef[] {
	return fields.filter((field) => field.type !== 'formula');
}

const PAIR = /\{\{([a-z]_[0-9a-z]+)\}\}(?:\.\{\{([a-z]_[0-9a-z]+)\}\})?/gu;

function alias(depth: number): string {
	return depth === 0 ? 't' : `x${depth}`;
}

// Formulas in one another double at each turn: past this, one is refused rather than written out, and past ten times it all of a table's.
const MAX_SQL = 1_000_000;
const MAX_SHARED_SQL = 50_000;

/** Stored formulas as SQL: a lookup or a rollup becomes a subquery one alias deeper, formulas referring to formulas are inlined. */
class Compiler {
	public readonly tables = new Set<string>();

	private readonly memo = new Map<string, string>();

	private readonly visiting = new Set<string>();

	private written = 0;

	private readonly most: number;

	public constructor(
		private readonly ws: Workspace,
		tableId: string
	) {
		this.most = isSharedBase(ws.get(tableId)?.base) ? MAX_SHARED_SQL : MAX_SQL;
	}

	public column(field: FieldDef, depth: number): string {
		if (field.type !== 'formula') {
			return `${alias(depth)}.${field.id}`;
		}
		const key = `${field.id}@${depth}`;
		const known = this.memo.get(key);
		if (known !== undefined) {
			return known;
		}
		if (this.visiting.has(field.id)) {
			throw new FormulaError('self-reference', field.name);
		}
		this.visiting.add(field.id);
		try {
			const sql = `(${this.expr(field.table, field.expr ?? 'NULL', depth)})`;
			this.memo.set(key, sql);
			return sql;
		} finally {
			this.visiting.delete(field.id);
		}
	}

	/** A stored formula as one expression over the table's rows. */
	public formula(tableId: string, stored: string): string {
		const sql = this.expr(tableId, stored, 0);
		if (!isOneExpression(sql)) throw new FormulaError('one-expression');
		return sql;
	}

	/** A shared table and the account's own never enter one another's formulas: each runs apart, with its owner's text. */
	private apart(one: string, other: string): boolean {
		const [a, b] = [one, other].map((id) => this.ws.get(id)?.base);
		return a !== b && (isSharedBase(a) || isSharedBase(b));
	}

	private short(length: number): void {
		this.written += length;
		if (length > this.most || this.written > this.most * 10) throw new FormulaError('too-long');
	}

	private expr(tableId: string, stored: string, depth: number): string {
		this.short(stored.length);
		const found = rollupsOf(stored, (id) => this.ws.table(id) !== undefined);
		if ('missing' in found) {
			return 'NULL';
		}
		let out = '';
		let at = 0;
		for (const rollup of found) {
			out += this.tokens(tableId, stored.slice(at, rollup.from), depth);
			out += this.rollup(tableId, stored, rollup, depth);
			this.short(out.length);
			at = rollup.close + 1;
		}
		out += this.tokens(tableId, stored.slice(at), depth);
		this.short(out.length);
		return out;
	}

	private rollup(tableId: string, stored: string, rollup: Rollup, depth: number): string {
		const links = this.ws
			.fields(rollup.table)
			.filter((field) => field.type === 'link' && field.target === tableId);
		if (links.length !== 1 || this.apart(tableId, rollup.table)) {
			return 'NULL';
		}
		this.tables.add(rollup.table);
		const inner = alias(depth + 1);
		const args = this.tokens(tableId, stored.slice(rollup.open + 1, rollup.close), depth, {
			table: rollup.table,
			depth: depth + 1
		});
		return `(select ${rollup.fn}(${args}) from ${rollup.table} ${inner} where ${inner}.${links[0].id} = ${alias(depth)}.id)`;
	}

	private tokens(
		tableId: string,
		text: string,
		depth: number,
		child?: { table: string; depth: number }
	): string {
		let length = 0;
		return text.replace(PAIR, (_, first: string, second: string | undefined) => {
			const sql = this.token(tableId, depth, first, second, child);
			length += sql.length;
			if (length > this.most) throw new FormulaError('too-long');
			return sql;
		});
	}

	private token(
		tableId: string,
		depth: number,
		first: string,
		second: string | undefined,
		child?: { table: string; depth: number }
	): string {
		if (child !== undefined && first === child.table) {
			if (second === undefined) return `${alias(child.depth)}.id`;
			const field = this.ws.field(second);
			return field?.table === child.table ? this.column(field, child.depth) : 'NULL';
		}
		const field = this.ws.field(first);
		if (field === undefined || field.table !== tableId) return 'NULL';
		if (second === undefined) return this.column(field, depth);

		const target = this.ws.field(second);
		if (field.type !== 'link' || field.target === null || target?.table !== field.target) {
			return 'NULL';
		}
		if (!isSqlName(field.target) || this.apart(tableId, field.target)) return 'NULL';
		this.tables.add(field.target);
		const inner = alias(depth + 1);
		return `(select ${this.column(target, depth + 1)} from ${field.target} ${inner} where ${inner}.id = ${alias(depth)}.${field.id})`;
	}
}

export type FormulaProblems = Map<string, string>;

type FormulaColumns = {
	columns: Map<string, string>;
	tables: Set<string>;
	problems: FormulaProblems;
};

export function formulaColumns(ws: Workspace, tableId: string): FormulaColumns {
	const compiler = new Compiler(ws, tableId);
	const columns = new Map<string, string>();
	const problems: FormulaProblems = new Map();
	for (const field of ws.fields(tableId)) {
		if (field.type === 'formula') {
			try {
				const sql = compiler.column(field, 0).slice(1, -1);
				if (!isOneExpression(sql)) throw new FormulaError('one-expression');
				columns.set(field.id, sql);
			} catch (error) {
				columns.set(field.id, 'NULL');
				const problem = error instanceof FormulaError ? error.problem : errorText(error);
				if (problem !== 'self-reference') problems.set(field.id, problem);
			}
		}
	}
	compiler.tables.delete(tableId);
	return { columns, tables: compiler.tables, problems };
}

export function insertRowsSql(
	engine: Engine,
	tableId: string,
	fields: FieldDef[],
	rows: Rec[]
): void {
	if (rows.length === 0) {
		return;
	}

	const columns = ['id', CREATED, ...stored(fields).map((field) => field.id)];
	const sql = `insert or replace into ${tableId} (${columns.map(quote).join(', ')}) values (${columns.map(() => '?').join(', ')})`;

	for (const row of rows) {
		const at = row.data[CREATED];
		engine.exec(sql, [
			row.id,
			typeof at === 'number' ? at : 0,
			...stored(fields).map((field) => storageValue(field, row.data[field.id]))
		]);
	}
}

// An aggregate yields its one row even over no rows; a row formula or a window yields none.
function isBareAggregate(engine: Engine, tableId: string, sql: string): boolean {
	return engine.all(`select (${sql}) as v from ${tableId} t where 0`).length > 0;
}

function viewSql(tableId: string, formulas: Map<string, string>): string {
	const computed = [...formulas].map(([id, sql]) => `(${sql}) as ${id}`);
	return `create view v_${tableId} as select ${['t.*', ...computed].join(', ')} from ${tableId} t`;
}

export function errorText(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	return message.replace(/^.*?SQLITE_\w+: sqlite3 result code \d+: /u, '');
}

const loaded = new WeakMap<Engine, Map<string, { ws: Workspace; revision: number }>>();

/** Copies a table's rows into the engine, unless this workspace's copy at this revision is already there. */
function loadTable(engine: Engine, ws: Workspace, tableId: string): void {
	let tables = loaded.get(engine);
	if (tables === undefined) {
		tables = new Map();
		loaded.set(engine, tables);
	}
	const revision = ws.revision(tableId);
	const known = tables.get(tableId);
	if (known?.ws === ws && known.revision === revision) {
		return;
	}

	const fields = ws.fields(tableId);
	engine.exec(`drop table if exists ${tableId}`);
	const columns = stored(fields).map((field) => `${field.id} ${affinity(field)}`);
	engine.exec(
		`create table ${tableId} (id TEXT PRIMARY KEY, ${quote(CREATED)} REAL${columns.map((column) => `, ${column}`).join('')})`
	);

	engine.exec('begin');
	try {
		insertRowsSql(engine, tableId, fields, ws.rows(tableId));
		engine.exec('commit');
	} catch (error) {
		engine.exec('rollback');
		throw error;
	}
	for (const field of fields) {
		if (field.type === 'link') {
			engine.exec(`create index ${tableId}_${field.id} on ${tableId} (${field.id})`);
		}
	}
	tables.set(tableId, { ws, revision });
}

/** The tables a table's formulas read besides its own: its SQL copy is stale once one of them moves. */
export function formulaTables(ws: Workspace, tableId: string): Set<string> {
	return formulaColumns(ws, tableId).tables;
}

/** The tables one formula not yet on the table reads. */
export function tablesRead(ws: Workspace, tableId: string, stored: string): Set<string> {
	const compiler = new Compiler(ws, tableId);
	try {
		compiler.formula(tableId, stored);
	} catch {
		// Refused before it runs: it reads nothing.
	}
	return compiler.tables;
}

// How long a formula that ran past its time is left out before it is tried again.
export const SLOW_FOR = 60_000;

/** The time a table's formulas get over its rows, `each` and in `total`; `slow` keeps the ones past it, by their SQL. */
export type Trial = {
	each: number;
	total: number;
	length: number;
	slow: Map<string, number>;
};

/** What is wrong with a formula, null for nothing: SQLite's word, a column total, or the time it takes over the rows. */
function refusal(
	engine: Engine,
	tableId: string,
	sql: string,
	trial: Trial | undefined,
	end: number
): string | null {
	const check = (): string | null =>
		isBareAggregate(engine, tableId, sql) ? BARE_AGGREGATE : null;
	const key = `${tableId} ${sql}`;
	if ((trial?.slow.get(key) ?? 0) > Date.now()) return INTERRUPTED;

	const ms = trial === undefined ? 0 : Math.min(trial.each, end - Date.now());
	try {
		if (trial === undefined) return check();
		return engine.within({ ms, length: trial.length }, () => {
			const bare = check();
			if (bare === null) {
				engine.all(`select count(v) from (select (${sql}) as v from ${tableId} t)`);
			}
			return bare;
		});
	} catch (error) {
		const problem = errorText(error);
		// One left with little time by those before it gets its turn at the next change.
		if (trial !== undefined && problem === INTERRUPTED && ms > trial.each / 2) {
			trial.slow.set(key, Date.now() + SLOW_FOR);
		}
		return problem;
	}
}

/** Rebuilds one table, the tables its formulas read, and its `v_` view; a formula SQLite refuses, or one its `trial` stops, evaluates to NULL. */
export function materializeTable(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	trial?: Trial
): FormulaProblems {
	const { columns: formulas, tables, problems } = formulaColumns(ws, tableId);
	engine.free(() => {
		engine.exec(`drop view if exists v_${tableId}`);
		for (const id of [tableId, ...tables]) {
			loadTable(engine, ws, id);
		}
	});

	const end = Date.now() + (trial?.total ?? 0);
	for (const [id, sql] of formulas) {
		if (sql === 'NULL') continue;
		const problem = refusal(engine, tableId, sql, trial, end);
		if (problem !== null) {
			problems.set(id, problem);
			formulas.set(id, 'NULL');
		}
	}

	engine.exec(viewSql(tableId, formulas));
	return problems;
}

/** The table's view with no formula left in it, for one that passed its trial and fails after all. */
export function withoutFormulas(engine: Engine, ws: Workspace, tableId: string): void {
	const formulas = ws.fields(tableId).filter((field) => field.type === 'formula');
	engine.free(() => {
		engine.exec(`drop view if exists v_${tableId}`);
		engine.exec(viewSql(tableId, new Map(formulas.map((field) => [field.id, 'NULL']))));
	});
}

function formulaSql(engine: Engine, ws: Workspace, tableId: string, stored: string): string {
	const compiler = new Compiler(ws, tableId);
	const sql = compiler.formula(tableId, stored);
	engine.free(() => {
		for (const id of [tableId, ...compiler.tables]) {
			loadTable(engine, ws, id);
		}
	});
	return sql;
}

/** What a formula not yet on the table would give each row; empty if SQLite refuses it, a `QueryError` if a bounded engine interrupts it. */
export function formulaValues(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	stored: string
): Map<string, SqlValue> {
	try {
		const sql = formulaSql(engine, ws, tableId, stored);
		const rows = engine.all(`select t.id as id, (${sql}) as v from ${tableId} t`);
		return new Map(rows.map((row) => [String(row.id), row.v]));
	} catch (error) {
		if (errorText(error) === INTERRUPTED) {
			throw new QueryError(INTERRUPTED);
		}
		return new Map();
	}
}

/** The computed values of a table's formula fields for the given rows; the base must be materialized. */
export function formulaCells(
	engine: Engine,
	tableId: string,
	fields: string[],
	rows: string[]
): [string, SqlValue[]][] {
	if (fields.length === 0 || rows.length === 0) {
		return [];
	}
	const sql = `select id, ${fields.map(quote).join(', ')} from v_${tableId} where id in (${rows.map(() => '?').join(', ')})`;
	return engine.all(sql, rows).map((row) => [String(row.id), fields.map((id) => row[id] ?? null)]);
}

/** Every row's formula values, by row id; the table must be materialized. */
export function computedCells(
	engine: Engine,
	ws: Workspace,
	tableId: string
): [string, Record<string, SqlValue>][] {
	const formulas = ws
		.fields(tableId)
		.filter((field) => field.type === 'formula')
		.map((field) => field.id);
	if (formulas.length === 0) {
		return [];
	}
	return engine
		.all(`select id, ${formulas.map(quote).join(', ')} from v_${tableId}`)
		.map((row) => [
			String(row.id),
			Object.fromEntries(formulas.map((id) => [id, plainCell(row[id])]))
		]);
}

/** Why SQLite refuses a stored formula on this table, or null; the table must be materialized. */
export function formulaProblem(
	engine: Engine,
	ws: Workspace,
	tableId: string,
	stored: string
): string | null {
	try {
		const sql = formulaSql(engine, ws, tableId, stored);
		engine.all(`select (${sql}) as v from ${tableId} t limit 1`);
		return isBareAggregate(engine, tableId, sql) ? BARE_AGGREGATE : null;
	} catch (error) {
		return error instanceof FormulaError ? error.problem : errorText(error);
	}
}

function primaryColumn(ws: Workspace, tableId: string): string {
	return ws.primaryField(tableId)?.id ?? 'id';
}

/**
 * Views named as the person reads them — `"Sets"."Weight"` — over the `v_` views, for SQL
 * written by an assistant. A link reads as the linked row's first text field.
 */
export function createNamedViews(
	engine: Engine,
	ws: Workspace,
	baseId: string,
	linked: Iterable<string> = []
): void {
	const used = new Set<string>();

	for (const id of new Set([...ws.tables(baseId).map((table) => table.id), ...linked])) {
		const table = ws.table(id);
		if (table === undefined) continue;
		let name = table.name;
		for (let n = 2; used.has(name.toLowerCase()); n += 1) {
			name = `${table.name} (${n})`;
		}
		used.add(name.toLowerCase());

		const taken = new Set(['_id']);
		const columns = ['v.id as "_id"', `v.${quote(CREATED)} as "_created"`];

		for (const field of ws.fields(table.id)) {
			let label = field.name;
			for (let n = 2; taken.has(label.toLowerCase()); n += 1) {
				label = `${field.name} (${n})`;
			}
			taken.add(label.toLowerCase());

			const target = field.type === 'link' ? linkedInto(ws, field) : undefined;
			const value =
				target === undefined
					? `v.${field.id}`
					: `(select x.${primaryColumn(ws, target)} from v_${target} x where x.id = v.${field.id})`;

			columns.push(`${value} as ${quote(label)}`);
		}

		engine.exec(`drop view if exists ${quote(name)}`);
		engine.exec(`create view ${quote(name)} as select ${columns.join(', ')} from v_${table.id} v`);
	}
}

/** The table a link leads into, one deleted with its space included: its rows still name the link. */
function linkedInto(ws: Workspace, field: FieldDef): string | undefined {
	const { target } = field;
	// It goes into SQL as it is, and a device can push any id.
	return target !== null && isSqlName(target) && ws.get(target)?.kind === 'table'
		? target
		: undefined;
}

/** A space's tables, those of `also`, and whatever any of them links to from another space. */
function linkedTables(ws: Workspace, baseId: string, also: string[]): Set<string> {
	const ids = new Set([...ws.tables(baseId).map((table) => table.id), ...also]);

	// A set grows while it is walked, so a target's own links follow.
	for (const id of ids) {
		for (const field of ws.fields(id)) {
			const target = field.type === 'link' ? linkedInto(ws, field) : undefined;
			if (target !== undefined) ids.add(target);
		}
	}
	return ids;
}

/** The tables computing in a space reads: those `materializeBase` loads, those their formulas read, and those `unsaved` reads. */
export function reachedTables(
	ws: Workspace,
	baseId: string,
	also: string[] = [],
	unsaved?: { table: string; stored: string }
): Set<string> {
	const reached = linkedTables(ws, baseId, also);
	for (const id of [...reached]) {
		for (const read of formulaColumns(ws, id).tables) reached.add(read);
	}
	if (unsaved !== undefined) {
		for (const read of tablesRead(ws, unsaved.table, unsaved.stored)) reached.add(read);
	}
	return reached;
}

/** How many fields of other spaces link into this one or compute from its tables. */
export function fieldsReading(ws: Workspace, baseId: string): number {
	const inside = new Set(ws.tables(baseId).map((table) => table.id));
	const reads = (field: FieldDef): boolean =>
		field.type === 'link'
			? field.target !== null && inside.has(field.target)
			: field.type === 'formula' &&
				field.expr !== null &&
				[...tablesRead(ws, field.table, field.expr)].some((id) => inside.has(id));
	return ws
		.bases()
		.filter((base) => base.id !== baseId)
		.flatMap((base) => ws.tables(base.id))
		.flatMap((table) => ws.fields(table.id))
		.filter(reads).length;
}

/** What the SQL worker is sent: the account's shape and the rows in reach. A shared table only reads itself. */
export function computeRecords(
	ws: Workspace,
	baseId: string,
	also: string[] = [],
	unsaved?: { table: string; stored: string }
): Rec[] {
	if (isSharedBase(baseId)) return ws.baseRecords(baseId);
	const rows = [...reachedTables(ws, baseId, also, unsaved)].flatMap((id) =>
		ws.everChildren(id, 'row')
	);
	return [...ws.shape(), ...rows.filter((rec) => !isDeleted(rec))];
}

export function materializeBase(
	engine: Engine,
	ws: Workspace,
	baseId: string,
	named = false,
	also: string[] = []
): Map<string, FormulaProblems> {
	const out = new Map<string, FormulaProblems>();
	const ids = linkedTables(ws, baseId, also);

	for (const id of ids) {
		if (ws.get(id)?.kind === 'table') out.set(id, materializeTable(engine, ws, id));
	}

	if (named) {
		createNamedViews(engine, ws, baseId, ids);
	}

	return out;
}

export class QueryError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = 'QueryError';
	}
}

export type QueryPage = {
	columns: string[];
	rows: SqlValue[][];
	/** The offset of the next page, or null on the last one. */
	next: number | null;
	/** How many text cells were cut to `cell` characters. */
	cut: number;
};

export type QueryLimits = { offset?: number; rows?: number; bytes?: number; cell?: number };

// Literals, quoted names and comments blanked, so a `;` left over separates statements.
const UNQUOTED =
	/'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/gu;

// sqlite-wasm hands back a blob as a Uint8Array, an integer past 2^53 as a bigint, an overflow as Infinity.
function plainCell(value: unknown): SqlValue {
	if (value instanceof Uint8Array) {
		return `x'${Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')}'`;
	}
	if (typeof value === 'bigint') {
		return String(value);
	}
	if (typeof value === 'number' && !Number.isFinite(value)) {
		return null;
	}
	return value as SqlValue;
}

/** One read-only statement, one page capped in rows, in JSON bytes and per text cell; the engine must already be in `query_only` mode. */
export function readQuery(
	engine: Engine,
	sql: string,
	{ offset = 0, rows: most = 200, bytes = 48_000, cell = 2_000 }: QueryLimits = {}
): QueryPage {
	const statement = sql.trim().replace(/;\s*$/u, '');

	if (statement.replace(UNQUOTED, ' ').includes(';')) {
		throw new QueryError('one statement at a time');
	}

	const rows: SqlValue[][] = [];
	let size = 2;
	let cut = 0;
	let more = false;

	let columns: string[];
	try {
		// The newline ends a trailing `--` comment before it can swallow the limit.
		columns = engine.each(
			`select * from (${statement}\n) limit ${most + 1} offset ${offset}`,
			(row) => {
				let shortened = 0;
				const values = row.map((raw) => {
					const value = plainCell(raw);
					if (typeof value === 'string' && value.length > cell) {
						shortened += 1;
						return `${value.slice(0, cell)}…`;
					}
					return value;
				});
				size += JSON.stringify(values).length + 1;
				if (rows.length === most || (size > bytes && rows.length > 0)) {
					more = true;
					return false;
				}
				cut += shortened;
				rows.push(values);
				return true;
			}
		);
	} catch (error) {
		throw new QueryError(errorText(error));
	}

	return { columns, rows, next: more ? offset + rows.length : null, cut };
}
