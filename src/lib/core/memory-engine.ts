import type init from '@sqlite.org/sqlite-wasm';

import { registerFunctions } from './functions.ts';
import { Interrupted, watch } from './patience.ts';
import type { Engine, SqlRow, SqlValue } from './sql.ts';

export type Sqlite3 = Awaited<ReturnType<typeof init>>;

export type EngineLimits = { ms: number; length: number };

export type MemoryEngine = Engine & {
	readOnly(): void;
	/** Every later statement stops after `ms`, and no string or blob grows past `length` bytes. */
	bound(limits: EngineLimits): void;
	/** Runs what isn't a stored text's doing, free of every limit. */
	free<T>(run: () => T): T;
	/** Runs statements that share these limits, in place of each having the engine's; `bound` first. */
	within<T>(limits: EngineLimits, run: () => T): T;
	close(): void;
};

const PROGRESS_STEPS = 200;

// SQLite gives up on a statement that needs more, rather than take the page or the server with it.
const MAX_HEAP = 512 * 1024 * 1024;

/** With `strange` limits, one for formulas somebody else wrote where nothing can kill it: slower functions that stop in time. */
export function memoryEngine(sqlite3: Sqlite3, strange?: EngineLimits): MemoryEngine {
	const { capi } = sqlite3;
	const db = new sqlite3.oo1.DB(':memory:');
	registerFunctions(sqlite3, db, strange !== undefined);

	const pointer = db.pointer as number;
	const longest = capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, -1);
	let limits: EngineLimits = { ms: Infinity, length: longest };
	let shared: number | null = null;
	let deadline = Infinity;
	const late = (): boolean => deadline < Infinity && Date.now() > deadline;

	function timed<T>(run: () => T): T {
		deadline = shared ?? Date.now() + limits.ms;
		watch(late);
		if (late()) throw new Interrupted();
		try {
			return run();
		} catch (error) {
			throw late() ? new Interrupted() : error;
		} finally {
			watch(() => false);
		}
	}

	/** SQLite holds a bound string to the same length as a computed one, in bytes. */
	function fitting<T>(bind: SqlValue[], run: () => T): T {
		const sizes = bind.map((value) => (typeof value === 'string' ? value.length * 3 : 0));
		const was = capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, -1);
		capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, Math.max(was, ...sizes));
		try {
			return run();
		} finally {
			capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, was);
		}
	}

	function limited<T>(length: number, until: number, run: () => T): T {
		const before = shared;
		const was = capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, length);
		shared = until;
		try {
			return run();
		} finally {
			shared = before;
			capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, was);
		}
	}

	function bound(next: EngineLimits): void {
		limits = next;
		db.exec(`pragma hard_heap_limit = ${MAX_HEAP}`);
		capi.sqlite3_progress_handler(pointer, PROGRESS_STEPS, () => (late() ? 1 : 0), 0);
		capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, next.length);
	}
	if (strange !== undefined) bound(strange);

	return {
		exec(sql: string, bind?: SqlValue[]): void {
			timed(() => db.exec({ sql, bind: bind ?? [] }));
		},
		all(sql: string, bind?: SqlValue[]): SqlRow[] {
			return fitting(bind ?? [], () =>
				timed(
					() =>
						db.exec({
							sql,
							bind: bind ?? [],
							rowMode: 'object',
							returnValue: 'resultRows'
						}) as SqlRow[]
				)
			);
		},
		each(sql: string, take: (row: SqlValue[]) => boolean): string[] {
			return timed(() => {
				const statement = db.prepare(sql);
				try {
					const columns = statement.getColumnNames();
					while (statement.step()) {
						if (!take(statement.get([]) as SqlValue[])) break;
					}
					return columns;
				} finally {
					statement.finalize();
				}
			});
		},
		readOnly(): void {
			db.exec('pragma query_only = on');
		},
		bound,
		free(run) {
			return limited(longest, Infinity, run);
		},
		within({ ms, length }, run) {
			return limited(length, Date.now() + ms, run);
		},
		close(): void {
			db.close();
		}
	};
}
