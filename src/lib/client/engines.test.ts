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
	});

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
