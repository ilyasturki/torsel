import init from '@sqlite.org/sqlite-wasm';
import { beforeAll, describe, expect, it } from 'vitest';

import { chartData } from './chart.ts';
import { Hlc } from './clock.ts';
import type { MemoryEngine } from './engine.ts';
import { openEngine } from './engine.ts';
import { BARE_AGGREGATE, isOneExpression } from './formula.ts';
import type { Aggregate } from './chart.ts';
import type { Kind, Value } from './model.ts';
import type { FormulaProblems, Trial } from './sql.ts';
import { computedCells, formulaValues, materializeBase, materializeTable } from './sql.ts';
import { Workspace } from './workspace.ts';

const BASE = 's_hostile_0123456789ab';
const TABLE = 't_hostile';
const trial = (): Trial => ({ each: 200, total: 600, length: 200_000, slow: new Map() });

/** A table as a stranger's account could store it, with two rows and a formula that works. */
function table(formulas: Record<string, string>): Workspace {
	const ws = new Workspace();
	const clock = new Hlc('a').tick();
	const put = (id: string, kind: Kind, parent: string, data: Record<string, Value>): void => {
		const clocks = Object.fromEntries(Object.keys(data).map((key) => [key, clock]));
		ws.put({ id, kind, base: BASE, parent, data, clocks });
	};
	put(BASE, 'base', '', { name: 'Base' });
	put(TABLE, 'table', BASE, { name: 'Table' });
	put('f_text', 'field', TABLE, { name: 'Text', type: 'text' });
	put('f_number', 'field', TABLE, { name: 'Number', type: 'number' });
	const all = { f_fine: '{{f_number}} * 2', ...formulas };
	for (const [id, expr] of Object.entries(all)) {
		put(id, 'field', TABLE, { name: id, type: 'formula', result: 'number', expr });
	}
	put('r_one', 'row', TABLE, { f_text: 'one', f_number: 1 });
	put('r_two', 'row', TABLE, { f_text: 'two', f_number: 2 });
	return ws;
}

const COUNT_FOREVER =
	'(with recursive c(n) as (select 1 union all select n+1 from c) select count(*) from c)';

const HOSTILE: Record<string, string> = {
	'counts forever': COUNT_FOREVER,
	'counts forever in a total': `count(*) + ${COUNT_FOREVER}`,
	'backtracks forever': `REGEXMATCH(REPT('a', 40) || 'b', '^(a+)+$')`,
	'backtracks in a replacement': `REGEXREPLACE(REPT('a', 60), '(a|a)+b', '')`,
	'searches long text for long text': Array.from(
		{ length: 200 },
		() => `instr(REPT('a', 190000), REPT('a', 90000) || 'b')`
	).join('+'),
	'matches long text': `REPT('a', 190000) like '%' || REPT('a', 90000) || 'b%'`,
	'replaces in long text': `length(replace(REPT('a', 190000), REPT('a', 90000) || 'b', ''))`,
	'finds in long text': `FIND(REPT('a', 90000) || 'b', REPT('a', 190000))`,
	'matches a criterion in long text': `(select COUNTIF(REPT('a', 190000), '*' || REPT('a', 90000) || 'b'))`
};

const REFUSED: Record<string, [string, string | RegExp]> = {
	'leaves the engine read-only': [
		`1) as x from ${TABLE}; pragma query_only = on; select (1`,
		'one-expression'
	],
	'closes the parenthesis it is put in': ['1) as f_x, (2', 'one-expression'],
	'opens one it leaves open': ['(1', 'one-expression'],
	'hides the rest behind a comment': ['1 -- ', 'one-expression'],
	'hides the rest behind a long comment': ['1 /* ', 'one-expression'],
	'ends early': ["1\0) 'x", 'one-expression'],
	'leaves a text open': ["'1", 'one-expression'],
	'hides its end in a text it closes': [
		`'{{f_quote}}) from ${TABLE}; select ('`,
		/one-expression|syntax error/u
	],
	'asks for a value': ['?', 'one-expression'],
	'is written past any length': ['1' + '+1'.repeat(40_000), 'too-long'],
	'holds a pattern that can’t be stopped': [`REGEXMATCH({{f_text}}, '(?i:ONE)')`, /^pattern$/u],
	'holds a pattern that unrolls too far': [`REGEXEXTRACT({{f_text}}, '.{0,50000}')`, /^pattern$/u],
	'folds the rows': ['count(*)', BARE_AGGREGATE],
	'calls what is not there': ['nope(1)', /no such function/u],
	'breaks on a row': [`json_extract({{f_text}}, '$.a')`, /malformed JSON/u],
	'fills the memory': [
		`(with recursive c(n, x) as (select 1, randomblob(190000) union select n+1, randomblob(190000) from c limit 20000) select max(x) from c)`,
		/out of memory|interrupted/u
	]
};

describe('a formula written to harm', () => {
	let engine: MemoryEngine;
	beforeAll(async () => {
		engine = await openEngine({ ms: Infinity, length: 1_000_000 });
	});

	function built(ws: Workspace, limits = trial()): FormulaProblems {
		return materializeTable(engine, ws, TABLE, limits);
	}
	const fine = (ws: Workspace): unknown[] =>
		computedCells(engine, ws, TABLE).map(([, cells]) => cells.f_fine);

	it.each(Object.entries(HOSTILE))('is stopped when it %s', (_, expr) => {
		const ws = table({ f_harm: expr });
		const started = Date.now();
		const problems = built(ws);
		expect(Date.now() - started).toBeLessThan(1_000);
		expect([...problems]).toEqual([['f_harm', 'interrupted']]);
		expect(fine(ws)).toEqual([2, 4]);
	});

	it.each(Object.entries(REFUSED))('is refused when it %s', (_, [expr, problem]) => {
		const ws = table({ f_quote: "'''a'''", f_harm: expr });
		expect(built(ws).get('f_harm')).toMatch(problem);
		expect(fine(ws)).toEqual([2, 4]);
		expect(() => engine.exec('create table t_after (id)')).not.toThrow();
		engine.exec('drop table t_after');
	});

	it('is left out for a while once it ran past its time', () => {
		const limits = trial();
		const ws = table({ f_harm: COUNT_FOREVER });
		built(ws, limits);
		const started = Date.now();
		expect([...built(ws, limits)]).toEqual([['f_harm', 'interrupted']]);
		expect(Date.now() - started).toBeLessThan(100);
	});

	it('lets an app’s own list of ids run past the length a formula may write', () => {
		engine.bound({ ms: 2_000, length: 1_000 });
		const ids = JSON.stringify(Array.from({ length: 200 }, (_, at) => `r_${at}`));
		const [row] = engine.all('select count(*) as n from json_each(?)', [ids]);
		expect(row.n).toBe(200);
		expect(() => engine.all(`select REPT('a', 2000)`)).toThrow();
		engine.bound({ ms: Infinity, length: 1_000_000 });
	});

	it('takes a bounded time however many there are', () => {
		const many = Array.from({ length: 40 }, (_, at) => [`f_h${at}`, `${COUNT_FOREVER} + ${at}`]);
		const started = Date.now();
		expect(built(table(Object.fromEntries(many))).size).toBe(40);
		expect(Date.now() - started).toBeLessThan(1_500);
	});

	it('is refused when formulas in one another would double without end', () => {
		const doubling = Array.from({ length: 40 }, (_, at) => [
			`f_d${at + 1}`,
			`{{f_d${at}}} + {{f_d${at}}}`
		]);
		const ws = table({ f_d0: '{{f_number}} + 1', ...Object.fromEntries(doubling) });
		const started = Date.now();
		const problems = built(ws);
		expect(Date.now() - started).toBeLessThan(1_500);
		expect(problems.get('f_d40')).toBe('too-long');
		expect(problems.has('f_d3')).toBe(false);
		expect(fine(ws)).toEqual([2, 4]);
	});

	it('is refused in a filter too', () => {
		const ws = table({});
		built(ws);
		const harm = `1) as v from ${TABLE} t; pragma query_only = on; select (1`;
		expect(formulaValues(engine, ws, TABLE, harm).size).toBe(0);
		expect(() => engine.exec('create table t_after (id)')).not.toThrow();
		engine.exec('drop table t_after');
	});

	it('may hold a comment that ends', () => {
		const ws = table({ f_noted: `{{f_number}} /* it's (half ; */ * 2 -- "then\n+ 1` });
		expect(built(ws).size).toBe(0);
		const cells = computedCells(engine, ws, TABLE).map(([, row]) => row.f_noted);
		expect(cells).toEqual([3, 5]);
	});

	it('is not held up by openings never closed', () => {
		const started = Date.now();
		for (const opening of ['--', ' /*', '[']) {
			expect(isOneExpression(opening.repeat(200_000))).toBe(false);
		}
		expect(Date.now() - started).toBeLessThan(1_000);
	});

	it('is worked out all the same when it only refers to itself', () => {
		const ws = table({ f_loop: '{{f_loop}} + 1' });
		expect(built(ws).size).toBe(0);
		expect(fine(ws)).toEqual([2, 4]);
	});

	it('leaves out ids that are SQL', () => {
		const ws = table({ 'f_x real); drop table t_hostile; --': '1', 'f_x) as y, (1': '1' });
		expect(built(ws).size).toBe(0);
		expect(ws.fields(TABLE).map((field) => field.id)).toEqual(['f_fine', 'f_number', 'f_text']);
		materializeBase(engine, ws, BASE, true);
		expect(fine(ws)).toEqual([2, 4]);
	});

	it('leaves out a calculation that is SQL', () => {
		const ws = table({});
		built(ws);
		const agg = 'max(1) from t_hostile; pragma query_only = on; select sum' as Aggregate;
		expect(chartData(engine, ws, TABLE, { x: 'f_text', y: 'f_number', agg })).toBeNull();
	});
});

describe('what stands in for SQLite’s own functions', () => {
	it('answers as SQLite does', async () => {
		const engine = await openEngine({ ms: Infinity, length: 1_000_000 });
		const plain = new (await init()).oo1.DB(':memory:');
		const texts = [
			"''",
			"'a'",
			"'A'",
			"'aab'",
			"'é😀b'",
			"'a%_b'",
			"'[a-c]*'",
			"'xAbÉ'",
			'80.0',
			'12',
			'null'
		];
		const patterns = ["'%'", "'a%'", "'%B'", "'_a%'", "'%a%b%'", "'É'", "'é%'"];
		const globs = [
			"'*'",
			"'a*'",
			"'?a*'",
			"'[a-c]*'",
			"'[^a]*'",
			"'*[]]*'",
			"'[a'",
			"'*b'",
			"'[a-]*'"
		];
		const calls = [
			...texts.flatMap((a) =>
				texts.flatMap((b) => [
					`instr(${a}, ${b})`,
					`trim(${a}, ${b})`,
					`ltrim(${a}, ${b})`,
					`rtrim(${a}, ${b})`,
					`replace(${a}, ${b}, 'zz')`
				])
			),
			...texts.flatMap((a) => patterns.map((b) => `${a} like ${b}`)),
			...texts.flatMap((a) => globs.map((b) => `${a} glob ${b}`)),
			"'a%b' like 'a\\%b' escape '\\'",
			"'axb' like 'a\\%b' escape '\\'",
			"'a' like 'a\\' escape '\\'",
			"replace('aXa', 'a', 80.0)",
			'typeof(replace(12, 1, 2))'
		];
		for (const call of calls) {
			const [wanted] = plain.exec({
				sql: `select ${call} as v`,
				rowMode: 'object',
				returnValue: 'resultRows'
			});
			expect([call, engine.all(`select ${call} as v`)[0].v]).toEqual([call, wanted.v]);
		}
		plain.close();
		engine.close();
	});
});
