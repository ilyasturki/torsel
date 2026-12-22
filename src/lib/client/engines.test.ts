import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { Kind, Value } from '../core/model.ts';
import { app } from './app.svelte.ts';

vi.hoisted(() => {
	const same = <T>(value: T): T => value;
	Object.assign(globalThis, { $state: Object.assign(same, { raw: same }) });
});

const FROM = 's_theirs_0123456789ab';
const OTHER = 's_others_ba9876543210';
const listed = `(select group_concat(name) from sqlite_schema)`;
const cased = `REGEXMATCH('ABC', '(?i:b)')`;
const forever =
	'(with recursive c(n) as (select 1 union all select n+1 from c) select count(*) from c)';

const formula = (expr: string, result = 'text') => ({ name: 'F', type: 'formula', result, expr });

/** An account with a private table, and two tables that two other people share with it. */
beforeAll(async () => {
	await app.openSample((ws, commit) => {
		const put = (
			id: string,
			kind: Kind,
			base: string,
			parent: string,
			set: Record<string, Value>
		) => commit([{ id, kind, base, parent, set }]);
		put('b_mine', 'base', 'b_mine', '', { name: 'Mine' });
		put('t_mine', 'table', 'b_mine', 'b_mine', { name: 'Accounts' });
		put('f_iban', 'field', 'b_mine', 't_mine', { name: 'IBAN', type: 'text' });
		put('f_near', 'field', 'b_mine', 't_mine', { name: 'Near', type: 'link', target: 't_theirs' });
		put('f_through', 'field', 'b_mine', 't_mine', formula('{{f_near}}.{{f_list}}'));
		put('f_plain', 'field', 'b_mine', 't_mine', formula("{{f_iban}} || '!'"));
		put('r_mine', 'row', 'b_mine', 't_mine', { f_iban: 'secret', f_near: 'r_theirs' });
		put(OTHER, 'base', OTHER, '', { name: 'other@example.com', role: 'viewer' });
		put('t_others', 'table', OTHER, OTHER, { name: 'Others' });
		put('f_other', 'field', OTHER, 't_others', formula("'fine'"));
		put('r_other', 'row', OTHER, 't_others', { _at: 1 });
		put(FROM, 'base', FROM, '', { name: 'owner@example.com', role: 'editor' });
		put('t_theirs', 'table', FROM, FROM, { name: 'Shared' });
		put('f_list', 'field', FROM, 't_theirs', formula(listed));
		put('f_read', 'field', FROM, 't_theirs', formula('(select f_iban from t_mine)'));
		put('f_link', 'field', FROM, 't_theirs', { name: 'Link', type: 'link', target: 't_mine' });
		put('f_linked', 'field', FROM, 't_theirs', formula('{{f_link}}.{{f_iban}}'));
		put('f_case', 'field', FROM, 't_theirs', formula(cased));
		put('f_stop', 'field', FROM, 't_theirs', formula(forever));
		put('r_theirs', 'row', FROM, 't_theirs', { _at: 1, f_link: 'r_mine' });
	});
	app.computed('t_mine');
	app.computed('t_others');
});

describe('a formula of a table someone shares', () => {
	it('sees none of the account’s own tables, nor those of anyone else', () => {
		const row = app.computed('t_theirs').get('r_theirs');
		expect(row?.f_list).toContain('t_theirs');
		expect(row?.f_list).not.toMatch(/t_mine|t_others/u);
		expect(row?.f_read).toBeNull();
		expect(row?.f_linked).toBeNull();
		expect(app.formulaProblems('t_theirs').get('f_read')).toContain('no such table');
		expect(app.formulaPreview('t_theirs', listed).get('r_theirs')).not.toMatch(/t_mine|t_others/u);
	});

	it('never runs beside the account’s own through a link of theirs', () => {
		const row = app.computed('t_mine').get('r_mine');
		expect(row?.f_plain).toBe('secret!');
		expect(row?.f_through).toBeNull();
	});
});

describe('a formula of one’s own', () => {
	const own = (expr: string, name = 'own'): unknown => {
		const at = `f_${name}`;
		app.apply(
			[{ id: at, kind: 'field', base: 'b_mine', parent: 't_mine', set: formula(expr) }],
			''
		);
		return app.computed('t_mine').get('r_mine')?.[at];
	};

	it('has no time limit', () => {
		const slow =
			'(with recursive c(n) as (select 1 union all select n+1 from c limit 6000000) select count(*) from c)';
		const started = Date.now();
		expect(own(slow)).toBe(6_000_000);
		expect(Date.now() - started).toBeGreaterThan(500);
		expect(app.formulaPreview('t_mine', slow).get('r_mine')).toBe(6_000_000);
	}, 30_000);

	it('takes the patterns a shared table refuses', () => {
		expect(own(cased)).toBe(1);
		expect(app.computed('t_theirs').get('r_theirs')?.f_case).toBeNull();
		expect(app.formulaProblems('t_theirs').get('f_case')).toBe('pattern');
	});

	it('is worked out after a shared one was stopped', () => {
		expect(app.formulaProblems('t_theirs').get('f_stop')).toBe('interrupted');
		expect(own("REPT('a', 3) || FIND('b', 'ab')")).toBe('aaa2');
	});

	it('leaves the others their values when it fails on a row', () => {
		expect(own("json_extract({{f_iban}}, '$.a')", 'broken')).toBeNull();
		expect(app.computed('t_mine').get('r_mine')?.f_plain).toBe('secret!');
		expect([...app.formulaProblems('t_mine').keys()]).toEqual(['f_broken']);
	});
});

describe('one’s own table a guest could write in', () => {
	const planted = `${'a'.repeat(60)}!`;
	const fragile = '^([a-z0-9]+\\.?)+@';
	const quick = <T>(run: () => T): T => {
		const started = Date.now();
		const value = run();
		expect(Date.now() - started).toBeLessThan(4_000);
		return value;
	};
	const put = (id: string, kind: Kind, parent: string, set: Record<string, Value>): void => {
		app.apply([{ id, kind, base: 'b_mine', parent, set }], '');
	};

	beforeAll(() => {
		put('t_open', 'table', 'b_mine', { name: 'Open', _guest: true });
		put('f_mail', 'field', 't_open', { name: 'Mail', type: 'text' });
		put('f_pattern', 'field', 't_open', { name: 'Pattern', type: 'text' });
		put('f_long', 'field', 't_open', formula('length({{f_mail}})', 'number'));
		put('f_ismail', 'field', 't_open', formula(`REGEXMATCH({{f_mail}}, '${fragile}')`));
		put('f_found', 'field', 't_open', formula('REGEXMATCH({{f_mail}}, {{f_pattern}})'));
		put('r_open', 'row', 't_open', { f_mail: planted, f_pattern: fragile });
		put('t_reads', 'table', 'b_mine', { name: 'Reads' });
		put('f_to', 'field', 't_reads', { name: 'To', type: 'link', target: 't_open' });
		put('r_reads', 'row', 't_reads', { f_to: 'r_open' });
	});

	it('answers whatever was planted in it, and says which columns take too long', () => {
		const row = quick(() => app.computed('t_open').get('r_open'));
		expect(row).toMatchObject({ f_long: 61, f_ismail: null, f_found: null });
		expect(Object.fromEntries(app.formulaProblems('t_open'))).toEqual({
			f_ismail: 'interrupted',
			f_found: 'interrupted'
		});
	});

	it('is as safe read from another table, by a formula there or one being typed', () => {
		const through = `REGEXMATCH({{f_to}}.{{f_mail}}, '${fragile}')`;
		expect(quick(() => app.formulaPreview('t_reads', through)).size).toBe(0);
		expect(quick(() => app.checkFormula('t_reads', through))).toBe('interrupted');
		put('f_through2', 'field', 't_reads', formula(through));
		expect(quick(() => app.computed('t_reads').get('r_reads'))).toMatchObject({ f_through2: null });
		expect(app.formulaProblems('t_reads').get('f_through2')).toBe('interrupted');
	});

	it('leaves the account’s other tables their functions', () => {
		expect(app.formulaPreview('t_mine', cased).get('r_mine')).toBe(1);
		expect(app.formulaPreview('t_open', cased).get('r_open') ?? null).toBeNull();
	});
});

describe('one’s own table too wide for SQLite', () => {
	it('reads as empty, without throwing', () => {
		app.apply(
			[
				{ id: 't_wide', kind: 'table', base: 'b_mine', parent: 'b_mine', set: { name: 'Wide' } },
				...Array.from({ length: 2_001 }, (_, index) => ({
					id: `f_w${index}`,
					kind: 'field' as const,
					base: 'b_mine',
					parent: 't_wide',
					set: index === 0 ? formula('1') : { name: `T${index}`, type: 'text' }
				}))
			],
			''
		);
		expect(app.computed('t_wide').size).toBe(0);
	});
});

describe('a read that fails for no formula’s doing', () => {
	it('redraws once, not for ever', async () => {
		const read = (): unknown =>
			app['read']('t_theirs', 'none', () => {
				throw new Error('integer overflow');
			});
		const before = app.version;
		expect(read()).toBe('none');
		await Promise.resolve();
		expect(read()).toBe('none');
		await Promise.resolve();
		expect(app.version).toBe(before + 1);
	});
});
