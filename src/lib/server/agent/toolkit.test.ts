import { MAX_CELL } from '#lib/core/values.ts';
import { describe, expect, it, vi } from 'vitest';

import { PATH, SOURCE } from '../../core/access.ts';
import { updateRecord } from '../../core/actions.ts';
import { Hlc } from '../../core/clock.ts';
import { CREATED } from '../../core/model.ts';
import { sourceMark } from '../../core/source.ts';
import { Workspace } from '../../core/workspace.ts';
import type { Effect } from '../../core/thread.ts';
import { inLocale, requestLocale } from '../http/locale.ts';
import type { ImageRef } from '../../core/images.ts';
import type { ImageHost } from '../images/host.ts';
import { IngestFailed } from '../images/ingest.ts';
import type { Sheet } from './files.ts';
import type { Action, ToolContext } from './toolkit.ts';
import catalog from '../../i18n/assistant.ts';
import { TOOLS, runTool, toolNamed } from './toolkit.ts';
import { gym } from './tools.fixture.test.ts';

vi.mock('$app/env', () => ({ building: false }));

function session(sheets: Record<string, Sheet> = {}): {
	ctx: ToolContext;
	actions: Action[];
	shown: Effect[];
	call: (name: string, input: unknown) => Promise<unknown>;
} {
	const ws = new Workspace();
	const hlc = new Hlc('ai');
	const actions: Action[] = [];
	const shown: Effect[] = [];
	const ctx: ToolContext = {
		ws,
		actor: { user: 'u_test', path: 'assistant' },
		commit(action) {
			for (const change of action.changes) {
				ws.stamp(change, hlc.tick());
			}
			actions.push(action);
		},
		reach: () => () => true,
		show: (effect) => shown.push(effect),
		sheet: (file) => sheets[file] ?? null
	};

	const call = async (name: string, input: unknown): Promise<unknown> => {
		const tool = toolNamed(name);
		if (tool === undefined) throw new Error(name);
		const outcome = await runTool(ctx, tool, input);
		return outcome.ok ? outcome.result : { error: outcome.error };
	};

	return { ctx, actions, shown, call };
}

describe('assistant tools', () => {
	it('writes a choice given in another case or without accents onto the existing one', async () => {
		const { call } = session();
		await call('create_base', { name: 'Food' });
		await call('create_table', {
			base: 'Food',
			name: 'Meals',
			fields: [
				{ name: 'Dish', type: 'text' },
				{ name: 'Cuisine', type: 'choice', choices: ['Italienne', 'Française'] },
				{ name: 'Tags', type: 'choices', choices: ['Végé'] }
			]
		});
		const target = { base: 'Food', table: 'Meals' };

		const added = (await call('add_rows', {
			...target,
			rows: [
				{ Dish: 'a', Cuisine: 'italienne', Tags: ['vege', 'VÉGÉ', 'Épicé'] },
				{ Dish: 'b', Cuisine: 'francaise', Tags: ['epice'] },
				{ Dish: 'c', Cuisine: 'Thaï' }
			]
		})) as { added: string[]; new_choices?: Record<string, string[]> };
		expect(added.new_choices).toEqual({ Tags: ['Épicé'], Cuisine: ['Thaï'] });

		const updated = await call('update_rows', {
			...target,
			updates: [{ id: added.added[2], values: { Cuisine: ' thai ' } }]
		});
		expect(updated).not.toHaveProperty('new_choices');

		await call('create_view', {
			...target,
			name: 'Italian',
			type: 'grid',
			config: { filters: [{ field: 'Cuisine', op: 'any-of', value: ['ITALIENNE', 'francaise'] }] }
		});
		await call('update_field', { ...target, field: 'Tags', choices: ['vege', 'épicé', 'Cru'] });

		const read = (await call('describe_base', { base: 'Food' })) as {
			tables: {
				fields: { name: string; choices?: { name: string }[] }[];
				views: { name: string; config: { filters?: { value?: unknown }[] } }[];
			}[];
		};
		const choices = (name: string) =>
			read.tables[0].fields.find((field) => field.name === name)?.choices?.map((c) => c.name);
		expect(choices('Cuisine')).toEqual(['Italienne', 'Française', 'Thaï']);
		// The spelling update_field is given renames the choice, in rows too.
		expect(choices('Tags')).toEqual(['vege', 'épicé', 'Cru']);
		const view = read.tables[0].views.find((item) => item.name === 'Italian');
		expect(view?.config.filters?.[0].value).toEqual(['Italienne', 'Française']);

		const cells = (await call('query', {
			base: 'Food',
			sql: 'select "Cuisine", "Tags" from "Meals" order by "Dish"'
		})) as { rows: unknown[][] };
		expect(cells.rows).toEqual([
			['Italienne', '["vege","épicé"]'],
			['Française', '["épicé"]'],
			['Thaï', null]
		]);
	});

	it('finds a table by its name when no base is given, and asks which when two bases hold it', async () => {
		const { call } = session();
		await call('create_base', { name: 'Food' });
		await call('create_table', {
			base: 'Food',
			name: 'Meals',
			fields: [{ name: 'Dish', type: 'text' }]
		});
		const row = { table: 'Meals', rows: [{ Dish: 'soup' }] };

		expect(await call('add_rows', row)).toHaveProperty('added');

		await call('create_base', { name: 'Gym' });
		expect(await call('add_rows', row)).toHaveProperty('added');

		await call('create_table', {
			base: 'Gym',
			name: 'Meals',
			fields: [{ name: 'Dish', type: 'text' }]
		});
		expect(await call('add_rows', row)).toEqual({
			error: expect.stringMatching(/^"Meals" names 2 tables: /u)
		});
	});

	it('moves a table to another base, where its link and the total reading it still work', async () => {
		const { ctx, call } = session({
			more: {
				kind: 'table',
				name: 'more.csv',
				rows: [
					['What', 'Amount'],
					['bus', '5']
				]
			}
		});
		await call('create_base', { name: 'Home' });
		await call('create_base', { name: 'Away' });
		await call('create_table', {
			base: 'Home',
			name: 'Trips',
			fields: [{ name: 'Trip', type: 'text' }]
		});
		await call('create_table', {
			base: 'Home',
			name: 'Costs',
			fields: [
				{ name: 'What', type: 'text' },
				{ name: 'Amount', type: 'number' },
				{ name: 'Trip', type: 'link', target: 'Trips' }
			]
		});
		await call('add_field', {
			base: 'Home',
			table: 'Trips',
			name: 'Spent',
			type: 'formula',
			formula: 'SUM("Costs"."Amount")'
		});
		await call('add_rows', { base: 'Home', table: 'Trips', rows: [{ Trip: 'Lisbon' }] });
		await call('add_rows', {
			base: 'Home',
			table: 'Costs',
			rows: [{ What: 'train', Amount: 40, Trip: 'Lisbon' }]
		});
		const listed = async () =>
			(
				(await call('list_bases', {})) as {
					bases: { name: string; tables: { name: string; rows: number }[] }[];
				}
			).bases.map((base) => [base.name, base.tables.map((table) => [table.name, table.rows])]);
		const records = ctx.ws.records.size;

		expect(await call('move', { table: 'Costs', to: 'Away' })).toMatchObject({ position: 1 });
		expect(ctx.ws.records.size).toBe(records);
		expect(await listed()).toEqual([
			['Home', [['Trips', 1]]],
			['Away', [['Costs', 1]]]
		]);
		await call('add_rows', {
			base: 'Away',
			table: 'Costs',
			rows: [{ What: 'hotel', Amount: 60, Trip: 'Lisbon' }]
		});
		const total = await call('query', { base: 'Home', sql: 'select "Spent" from "Trips"' });
		expect(total).toMatchObject({ rows: [[100]] });
		const linked = await call('query', {
			base: 'Away',
			sql: 'select "Trip" from "Costs" where "What" = \'hotel\''
		});
		expect(linked).toMatchObject({ rows: [['Lisbon']] });
		const joined = await call('query', {
			base: 'Away',
			sql: 'select distinct "Trips"."Trip" from "Costs" join "Trips" on "Trips"."Trip" = "Costs"."Trip"'
		});
		expect(joined).toMatchObject({ rows: [['Lisbon']] });
		expect(await call('import_file', { file: 'more', table: 'Costs' })).toMatchObject({
			added: 1
		});
		// A query sees one base: the refusal says where the table went.
		expect(await call('query', { base: 'Home', sql: 'select * from "costs"' })).toEqual({
			error: expect.stringContaining('"Costs" is now in the base "Away"')
		});
		// The base a caller learnt before the move still reaches it.
		expect(await call('delete_rows', { base: 'Home', table: 'Costs', ids: ['r_none'] })).toEqual({
			error: expect.not.stringContaining('table "Costs"')
		});

		await call('delete', { id: ctx.ws.bases()[0].id });
		expect(await listed()).toEqual([['Away', [['Costs', 3]]]]);
		// The link still reads by its title, not by the id of a row in the deleted base.
		const orphaned = await call('query', {
			base: 'Away',
			sql: 'select "Trip" from "Costs" where "What" = \'hotel\''
		});
		expect(orphaned).toMatchObject({ rows: [['Lisbon']] });
	});

	it('adds a total reading a table left in the space its table moved from', async () => {
		const { call } = session();
		await call('create_base', { name: 'Home' });
		await call('create_base', { name: 'Away' });
		await call('create_table', {
			base: 'Home',
			name: 'Plans',
			fields: [{ name: 'Plan', type: 'text' }]
		});
		await call('create_table', {
			base: 'Home',
			name: 'Sessions',
			fields: [
				{ name: 'Session', type: 'text' },
				{ name: 'Plan', type: 'link', target: 'Plans' }
			]
		});
		await call('add_rows', { base: 'Home', table: 'Plans', rows: [{ Plan: 'Spring' }] });
		await call('add_rows', {
			base: 'Home',
			table: 'Sessions',
			rows: [{ Session: 'One', Plan: 'Spring' }]
		});
		await call('move', { table: 'Plans', to: 'Away' });

		expect(
			await call('add_field', {
				base: 'Away',
				table: 'Plans',
				name: 'Done',
				type: 'formula',
				formula: 'COUNT("Sessions")'
			})
		).not.toHaveProperty('error');
		expect(await call('query', { base: 'Away', sql: 'select "Done" from "Plans"' })).toMatchObject({
			rows: [[1]]
		});
	});

	it('says a table a query misses has moved only when it left that space', async () => {
		const { call } = session();
		for (const name of ['Home', 'Away', 'Other']) await call('create_base', { name });
		await call('create_table', {
			base: 'Home',
			name: 'Readings',
			fields: [{ name: 'Day', type: 'text' }]
		});
		const missed = (base: string) => call('query', { base, sql: 'select * from "readings"' });

		expect(await missed('Other')).toEqual({
			error: expect.stringContaining('A table named "Readings" is in the base "Home"')
		});
		expect(await missed('Other')).not.toEqual({ error: expect.stringContaining('now') });
		await call('move', { table: 'Readings', to: 'Away' });
		expect(await missed('Home')).toEqual({
			error: expect.stringContaining('"Readings" is now in the base "Away"')
		});
		expect(await missed('Other')).toEqual({
			error: expect.stringContaining('A table named "Readings" is in the base "Away"')
		});
	});

	it('numbers a moved table whose name is taken there, and reorders tables and bases', async () => {
		const { call } = session();
		for (const base of ['Home', 'Away']) {
			await call('create_base', { name: base });
			for (const name of ['Notes', `${base} list`]) {
				await call('create_table', { base, name, fields: [{ name: 'Text', type: 'text' }] });
			}
		}
		const names = async () =>
			(
				(await call('list_bases', {})) as {
					bases: { name: string; tables: { name: string }[] }[];
				}
			).bases.map((base) => [base.name, base.tables.map((table) => table.name)]);

		expect(await call('move', { base: 'Home', table: 'Notes', to: 'Away' })).toMatchObject({
			name: 'Notes (2)',
			position: 3
		});
		await call('move', { base: 'Away', table: 'Notes (2)', position: 1 });
		await call('move', { base: 'Away', position: 1 });
		expect(await names()).toEqual([
			['Away', ['Notes (2)', 'Notes', 'Away list']],
			['Home', ['Home list']]
		]);
		expect(await call('move', { table: 'Notes', to: 'nowhere' })).toEqual({
			error: expect.stringContaining('nowhere')
		});
	});

	it('links to a row by its title whatever the type of its main field, and makes a chart without settings', async () => {
		const { call } = session();
		await call('create_base', { name: 'Food' });
		await call('create_table', {
			base: 'Food',
			name: 'Days',
			fields: [
				{ name: 'Day', type: 'date' },
				{ name: 'Goal', type: 'number' }
			]
		});
		await call('create_table', {
			base: 'Food',
			name: 'Meals',
			fields: [
				{ name: 'Dish', type: 'text' },
				{ name: 'Day', type: 'link', target: 'Days' }
			]
		});
		const days = (await call('add_rows', {
			table: 'Days',
			rows: [{ Day: '2026-12-22', Goal: 2000 }]
		})) as { added: string[] };

		await call('add_rows', {
			table: 'Meals',
			rows: [
				{ Dish: 'soup', Day: '2026-12-22' },
				{ Dish: 'rice', Day: days.added[0] }
			]
		});
		const read = (await call('query', {
			sql: 'select "Dish", "Day" from "Meals" order by "Dish"'
		})) as { rows: unknown[][] };
		expect(read.rows).toEqual([
			['rice', '2026-12-22'],
			['soup', '2026-12-22']
		]);
		expect(await call('add_rows', { table: 'Meals', rows: [{ Day: '2026-12-23' }] })).toEqual({
			error:
				'no row "2026-12-23" in Days, which "Day" links to; give its title or its _id, which query lists'
		});

		expect(
			await call('create_view', { table: 'Days', name: 'Trend', type: 'chart' })
		).toHaveProperty('id');
	});

	it('creates a table with its formulas in one call, or nothing at all', async () => {
		const { actions, call } = session();
		await call('create_base', { name: 'Food' });
		const fields = [
			{ name: 'Left', type: 'formula', formula: '2000 - "kcal"' },
			{ name: 'kcal', type: 'number' },
			{ name: 'Half', type: 'formula', formula: '"Left" / 2' }
		];
		const before = actions.length;

		expect(
			await call('create_table', {
				name: 'Meals',
				fields: [...fields, { name: 'Bad', type: 'formula', formula: '"Nope" + 1' }]
			})
		).toMatchObject({ error: expect.stringContaining('Nope') });
		expect(actions).toHaveLength(before);

		await call('create_table', { name: 'Meals', fields });
		await call('add_rows', { table: 'Meals', rows: [{ kcal: 500 }] });

		expect(
			await call('query', { sql: 'select "Left", "kcal", "Half" from "Meals"' })
		).toMatchObject({
			rows: [[1500, 500, 750]]
		});
		expect(actions).toHaveLength(before + 2);
	});

	it('applies what it writes and reads back its own changes', async () => {
		const { ctx, actions, call } = session();

		await call('create_base', { name: 'Muscu' });
		await call('create_table', {
			base: 'Muscu',
			name: 'Séries',
			fields: [
				{ name: 'Date', type: 'date' },
				{ name: 'Exercice', type: 'choice', choices: ['bench press'] },
				{ name: 'Poids', type: 'number' },
				{ name: 'Reps', type: 'number' }
			]
		});
		expect(actions.map((action) => action.summary)).toEqual([
			'New space "Muscu"',
			'New table "Séries"'
		]);

		const added = await call('add_rows', {
			base: 'Muscu',
			table: 'Séries',
			rows: [
				{ Date: '2026-10-29', Exercice: 'bench press', Poids: 80, Reps: 8 },
				{ Date: '2026-10-29', Exercice: 'squat', Poids: '100,5', Reps: 5 }
			]
		});
		expect(added).toHaveProperty('added');
		expect(actions[2].summary).toBe('Add 2 rows to Séries');
		expect(
			ctx.ws
				.fields(ctx.ws.tables(ctx.ws.bases()[0].id)[0].id)[1]
				.choices.map((choice) => choice.name)
		).toEqual(['bench press', 'squat']);

		const refused = await call('add_field', {
			base: 'Muscu',
			table: 'Séries',
			name: 'X',
			type: 'formula',
			formula: 'nope("Poids")'
		});
		expect(refused).toEqual({ error: expect.stringMatching(/no such function/u) });
		const total = await call('add_field', {
			base: 'Muscu',
			table: 'Séries',
			name: 'Total',
			type: 'formula',
			formula: 'SUM("Poids")'
		});
		expect(total).toEqual({ error: expect.stringMatching(/column total/u) });

		await call('add_field', {
			base: 'Muscu',
			table: 'Séries',
			name: '1RM estimé',
			type: 'formula',
			formula: 'ROUND("Poids" * (1 + "Reps" / 30.0), 1)'
		});

		const rows = (await call('query', {
			base: 'Muscu',
			sql: 'select "Exercice", "1RM estimé", "_id" from "Séries" order by "Exercice"'
		})) as { columns: string[]; rows: [string, number, string][] };
		expect(rows.columns).toEqual(['Exercice', '1RM estimé', '_id']);
		expect(rows.rows.map(([exercise, max]) => [exercise, max])).toEqual([
			['bench press', 101.3],
			['squat', 117.3]
		]);

		await call('delete_rows', { base: 'Muscu', table: 'Séries', ids: [rows.rows[1][2]] });
		expect(actions.at(-1)?.summary).toBe('Delete 1 row from Séries');
	});

	it('creates a table without naming a base', async () => {
		const { call, actions, ctx } = session();

		const first = (await call('create_table', {
			name: 'Weight',
			fields: [{ name: 'Kg', type: 'number' }]
		})) as { id: string; base: string };
		const second = (await call('create_table', {
			name: 'Expenses',
			fields: [{ name: 'Amount', type: 'number' }]
		})) as { id: string; base: string };

		expect(actions).toHaveLength(2);
		expect(second.base).toBe(first.base);
		expect(ctx.ws.tables(first.base).map((table) => table.name)).toEqual(['Weight', 'Expenses']);
	});

	it('colors the choices it creates as the app does, and keeps those already there', async () => {
		const { call, ctx } = session();
		const colors = (field: string): Record<string, string | null> => {
			const table = ctx.ws.tables(ctx.ws.bases()[0].id)[0];
			const found = ctx.ws.fields(table.id).find((candidate) => candidate.name === field);
			return Object.fromEntries((found?.choices ?? []).map((one) => [one.name, one.color]));
		};

		await call('create_table', {
			name: 'Clients',
			fields: [
				{ name: 'Name', type: 'text' },
				{ name: 'Stage', type: 'choice', choices: ['Lead', 'Talking'] }
			]
		});
		expect(colors('Stage')).toEqual({ Lead: 'orange', Talking: 'amber' });

		await call('add_rows', {
			base: 'Tables',
			table: 'Clients',
			rows: [{ Name: 'Acme', Stage: 'Won' }]
		});
		expect(colors('Stage')).toEqual({ Lead: 'orange', Talking: 'amber', Won: 'green' });

		await call('update_field', {
			base: 'Tables',
			table: 'Clients',
			field: 'Stage',
			choices: ['Lead', 'Talking', 'Won', 'Lost']
		});
		expect(colors('Stage')).toEqual({
			Lead: 'orange',
			Talking: 'amber',
			Won: 'green',
			Lost: 'teal'
		});

		await call('add_field', {
			base: 'Tables',
			table: 'Clients',
			name: 'Size',
			type: 'choice',
			choices: ['Big']
		});
		expect(colors('Size')).toEqual({ Big: 'orange' });
	});

	it('answers a bad name with the way to find the right one', async () => {
		const { call } = session();

		expect(await call('describe_base', { base: 'Nulle part' })).toEqual({
			error: 'no base "Nulle part": there is none'
		});
		await call('create_base', { name: 'Muscu' });
		expect(await call('describe_base', { base: 'Nulle part' })).toEqual({
			error: 'no base "Nulle part"; the bases are "Muscu"'
		});
		expect(await call('add_rows', { base: 'x' })).toEqual({ error: expect.any(String) });
	});

	it('sets a field to fill by AI from a prompt over named fields, and turns it off', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Films',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'IMDb', type: 'number' }
			]
		})) as { id: string; base: string };
		const [title, imdb] = ctx.ws.fields(made.id);
		expect(
			await call('update_field', {
				base: made.base,
				table: made.id,
				field: 'IMDb',
				fill: { prompt: 'IMDb rating of {Title}', web: true }
			})
		).toEqual({ updated: imdb.id, lost: 0 });
		expect(ctx.ws.field(imdb.id)?.fill).toEqual({
			prompt: `IMDb rating of {{${title.id}}}`,
			web: true,
			auto: false,
			since: 0
		});
		expect(
			await call('update_field', {
				base: made.base,
				table: made.id,
				field: 'IMDb',
				fill: { prompt: 'Rating of {Name}' }
			})
		).toEqual({ error: 'no field named "Name"; the fields are "Title", "IMDb"' });
		await call('update_field', { base: made.base, table: made.id, field: 'IMDb', fill: null });
		expect(ctx.ws.field(imdb.id)?.fill).toBeNull();
	});

	it('sets a date look and a formula result format, as the field sheet does', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Weigh-ins',
			fields: [
				{ name: 'Day', type: 'date' },
				{ name: 'Kg', type: 'number' }
			]
		})) as { id: string; base: string };
		await call('add_field', {
			base: made.base,
			table: made.id,
			name: 'Pounds',
			type: 'formula',
			formula: '"Kg" * 2.2046'
		});

		await call('update_field', {
			base: made.base,
			table: made.id,
			field: 'Day',
			dateStyle: 'weekday'
		});
		const pounds = await call('update_field', {
			base: made.base,
			table: made.id,
			field: 'Pounds',
			result: 'number',
			decimals: 1
		});
		expect(pounds).toEqual({ updated: expect.any(String), lost: 0 });

		const [day, , formula] = ctx.ws.fields(made.id);
		expect(day.dateStyle).toBe('weekday');
		expect(formula).toMatchObject({ result: 'number', decimals: 1, expr: expect.any(String) });
		expect(await call('describe_base', { base: made.base })).toMatchObject({
			tables: [
				{
					fields: expect.arrayContaining([
						expect.objectContaining({ name: 'Day', dateStyle: 'weekday' }),
						expect.objectContaining({ name: 'Pounds', result: 'number', decimals: 1 })
					])
				}
			]
		});
	});

	it('tells a writer in list_bases what a name field looks up and fills', async () => {
		const { call } = session();
		const made = (await call('create_table', {
			name: 'Meals',
			fields: [
				{ name: 'Food', type: 'text' },
				{ name: 'Kcal', type: 'number' }
			]
		})) as { id: string; base: string };
		const lookup = { provider: 'foods', fields: { kcal: 'Kcal' } };
		await call('update_field', { base: made.base, table: made.id, field: 'Food', lookup });

		expect(await call('list_bases', {})).toMatchObject({
			bases: [{ tables: [{ fields: [{ name: 'Food', lookup }, { name: 'Kcal' }] }] }]
		});
	});

	it('duplicates a table, a field, a view and rows, as the menus do', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Movies',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'Rating', type: 'number' }
			]
		})) as { id: string; base: string };
		await call('add_rows', {
			base: made.base,
			table: made.id,
			rows: [
				{ Title: 'Dune', Rating: 8 },
				{ Title: 'Heat', Rating: 9 }
			]
		});
		const at = { base: made.base, table: made.id };

		const field = (await call('duplicate', { ...at, field: 'Rating' })) as { created: string };
		expect(ctx.ws.field(field.created)?.name).toBe('Rating copy');
		expect(ctx.ws.rows(made.id).map((row) => row.data[field.created])).toEqual([8, 9]);

		const view = (await call('duplicate', { ...at, view: 'Grid', name: 'Best' })) as {
			created: string;
		};
		expect(ctx.ws.views(made.id).map((one) => one.name)).toEqual(['Grid', 'Best', 'Entry']);
		expect(view.created).toMatch(/^v_/u);

		const [dune] = ctx.ws.rows(made.id);
		const rows = (await call('duplicate', { ...at, rows: [dune.id] })) as { added: string[] };
		expect(rows.added).toHaveLength(1);
		expect(ctx.ws.rows(made.id).map((row) => row.data[ctx.ws.fields(made.id)[0].id])).toEqual([
			'Dune',
			'Dune',
			'Heat'
		]);
		expect(await call('duplicate', { ...at, rows: ['r_nothere000'] })).toEqual({
			error: expect.stringMatching(/no row/u)
		});

		const table = (await call('duplicate', at)) as { created: string };
		expect(ctx.ws.table(table.created)?.name).toBe('Movies copy');
		expect(ctx.ws.rows(table.created)).toHaveLength(3);
	});

	it('sets where a form takes its choices from, matched by field names, and clears it', async () => {
		const { call, ctx } = session();
		const items = (await call('create_table', {
			name: 'Items',
			fields: [
				{ name: 'Item', type: 'text' },
				{ name: 'Shop', type: 'choice', choices: ['Market', 'Bakery'] },
				{ name: 'Price', type: 'number' }
			]
		})) as { base: string };
		const buys = (await call('create_table', {
			base: items.base,
			name: 'Buys',
			fields: [
				{ name: 'Item', type: 'choice', choices: [] },
				{ name: 'Shop', type: 'choice', choices: ['Market', 'Bakery'] },
				{ name: 'Price', type: 'number' }
			]
		})) as { id: string };
		const at = { base: items.base, table: 'Buys' };
		const made = (await call('create_view', {
			...at,
			name: 'Shopping',
			type: 'entry',
			config: { daily: ['Shop'], source: { field: 'Item', table: 'Items' } }
		})) as { id: string };
		const views = async (): Promise<unknown> =>
			((await call('describe_base', { base: items.base })) as { tables: { views: unknown }[] })
				.tables[1].views;

		expect(await views()).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					config: expect.objectContaining({
						daily: ['Shop'],
						source: {
							field: 'Item',
							table: 'Items',
							name: 'Item',
							where: { field: 'Shop', equals: 'Shop' },
							starts: [{ field: 'Price', from: 'Price' }]
						}
					})
				})
			])
		);

		const update = (source: unknown): Promise<unknown> =>
			call('update_view', { ...at, view: made.id, config: { source } });
		await update({ field: 'Item', table: 'Items', where: null, starts: [] });
		expect(ctx.ws.view(made.id)?.config.source).not.toHaveProperty('where');
		expect(await update({ field: 'Price', table: 'Items' })).toEqual({
			error: expect.stringMatching(/not a choice, link or text/u)
		});
		expect(await update({ field: 'Item', table: 'Buys' })).toEqual({
			error: expect.stringMatching(/another table/u)
		});
		await update(null);
		expect(ctx.ws.view(made.id)?.config.source).toBeUndefined();
		expect(ctx.ws.view(made.id)?.config.daily).toHaveLength(1);
		expect(ctx.ws.fields(buys.id)).toHaveLength(3);
	});

	it('renames, resorts a view and deletes a base, as the person can by hand', async () => {
		const { call, actions, ctx } = session();
		const made = (await call('create_table', {
			name: 'Movies',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'Rating', type: 'number' }
			]
		})) as { id: string; base: string };
		const grid = ctx.ws.views(made.id)[0];

		await call('rename', { base: made.base, id: made.id, name: 'Films' });
		expect(ctx.ws.table(made.id)?.name).toBe('Films');

		await call('update_view', {
			base: made.base,
			table: 'Films',
			view: grid.name,
			config: {
				sort: [
					{ field: 'Rating', dir: 'desc' },
					{ field: 'Title', dir: 'asc' }
				]
			}
		});
		const [title, rating] = ctx.ws.fields(made.id).map((field) => field.id);
		expect(ctx.ws.view(grid.id)?.config.sort).toEqual([
			{ field: rating, dir: 'desc' },
			{ field: title, dir: 'asc' }
		]);
		expect(await call('describe_base', { base: made.base })).toMatchObject({
			tables: [
				{
					views: expect.arrayContaining([
						expect.objectContaining({
							config: {
								sort: [
									{ field: 'Rating', dir: 'desc' },
									{ field: 'Title', dir: 'asc' }
								]
							}
						})
					])
				}
			]
		});

		await call('update_view', {
			base: made.base,
			table: 'Films',
			view: grid.id,
			config: { sort: null }
		});
		expect(ctx.ws.view(grid.id)?.config.sort).toBeNull();

		const written = actions.length;
		expect(await call('delete', { base: made.base, id: made.base })).toEqual({
			error: expect.stringContaining('is the last base')
		});
		expect(ctx.ws.bases()).toHaveLength(1);
		expect(actions).toHaveLength(written);

		await call('create_base', { name: 'Second' });
		await call('delete', { base: made.base, id: made.base });
		expect(ctx.ws.bases().map((base) => base.name)).toEqual(['Second']);
		expect(actions.at(-1)?.summary).toMatch(/^Delete space/u);
	});

	it('keeps what "last time" is read on when an entry view fills another field', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Meals',
			fields: [{ name: 'Name', type: 'text' }]
		})) as { id: string; base: string };
		const view = (await call('create_view', {
			base: made.base,
			table: 'Meals',
			name: 'Visit',
			type: 'entry',
			config: { fields: ['Name'] }
		})) as { id: string };
		await call('add_field', {
			base: made.base,
			table: 'Meals',
			name: 'Kind',
			type: 'choice',
			choices: ['lunch']
		});
		expect(ctx.ws.view(view.id)?.config.match).toBeUndefined();

		await call('update_view', {
			base: made.base,
			table: 'Meals',
			view: view.id,
			config: { fields: ['Name', 'Kind'] }
		});

		expect(ctx.ws.view(view.id)?.config.fields).toHaveLength(2);
		expect(ctx.ws.view(view.id)?.config.match).toEqual([]);
	});

	it('sets filters, colour rules and totals by name, and refuses what a field cannot take', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Séries',
			fields: [
				{ name: 'Date', type: 'date' },
				{ name: 'Exercise', type: 'choice', choices: ['bench press', 'dips'] },
				{ name: 'Weight', type: 'number' },
				{ name: 'RPE', type: 'number' },
				{ name: 'Done', type: 'check' }
			]
		})) as { id: string; base: string };
		const [date, exercise, weight, rpe, done] = ctx.ws.fields(made.id).map((field) => field.id);
		const grid = ctx.ws.views(made.id).find((view) => view.type === 'grid');
		if (grid === undefined) throw new Error('no grid');

		const config = {
			filters: [
				{ field: 'exercise', op: 'any-of', value: ['Bench Press'] },
				{ field: 'Date', op: 'after', value: 'past-month' },
				{ field: null, op: 'formula', value: '"Weight" * 2 > 100' }
			],
			colors: [
				{ when: { field: 'RPE', op: 'gte', value: 9.5 }, color: 'red' },
				{ choices: 'Exercise' },
				{ scale: 'Weight', color: 'green' }
			],
			totals: { Weight: 'sum', RPE: 'avg', Done: 'checked' }
		};
		expect(
			await call('update_view', { base: made.base, table: 'Séries', view: grid.id, config })
		).toEqual({ updated: grid.id });
		expect(ctx.ws.view(grid.id)?.config).toMatchObject({
			filters: [
				{ field: exercise, op: 'any-of', value: ['bench press'] },
				{ field: date, op: 'after', value: 'past-month' },
				{ field: null, op: 'formula', value: `{{${weight}}} * 2 > 100` }
			],
			colors: [
				{ when: { field: rpe, op: 'gte', value: 9.5 }, color: 'red' },
				{ choices: exercise },
				{ scale: weight, color: 'green' }
			],
			totals: { [weight]: 'sum', [rpe]: 'avg', [done]: 'checked' }
		});
		const described = (await call('describe_base', { base: made.base })) as {
			tables: { views: { id: string; config: unknown }[] }[];
		};
		expect(described.tables[0].views.find((view) => view.id === grid.id)?.config).toMatchObject({
			filters: [
				{ field: 'Exercise', op: 'any-of', value: ['bench press'] },
				{ field: 'Date', op: 'after', value: 'past-month' },
				{ field: null, op: 'formula', value: '"Weight" * 2 > 100' }
			],
			totals: { Weight: 'sum', RPE: 'avg', Done: 'checked' }
		});

		const refused = async (patch: unknown): Promise<unknown> =>
			call('update_view', { base: made.base, table: 'Séries', view: grid.id, config: patch });
		expect(await refused({ filters: [{ field: 'Weight', op: 'checked' }] })).toEqual({
			error: expect.stringMatching(
				/^Weight takes is, is-not, gt.*, contains, not-contains, not checked$/u
			)
		});
		expect(await refused({ filters: [{ field: 'Weight', op: 'contains', value: '8' }] })).toEqual({
			updated: grid.id
		});
		expect(
			await refused({ filters: [{ field: 'Exercise', op: 'any-of', value: ['squat'] }] })
		).toEqual({
			error: expect.stringMatching(/no choice "squat"; its choices are bench press, dips/u)
		});
		expect(await refused({ filters: [{ field: 'Date', op: 'is', value: 'last week' }] })).toEqual({
			error: expect.stringMatching(/YYYY-MM-DD or one of today/u)
		});
		expect(
			await refused({
				filters: [{ field: null, op: 'formula', value: '"Weight" > AVG("Weight")' }]
			})
		).toEqual({ error: expect.stringMatching(/column total/u) });
		expect(
			await refused({
				colors: [{ when: { field: null, op: 'formula', value: 'nope("Weight")' }, color: 'red' }]
			})
		).toEqual({ error: expect.stringMatching(/no such function/u) });
		expect(await refused({ totals: { Exercise: 'sum' } })).toEqual({
			error: expect.stringMatching(/Exercise totals as count, not sum/u)
		});

		await call('update_view', {
			base: made.base,
			table: 'Séries',
			view: grid.id,
			config: { filters: null, colors: null, totals: null }
		});
		expect(ctx.ws.view(grid.id)?.config).toMatchObject({ filters: [], colors: [], totals: {} });
	});

	it('makes an entry view that keeps every field filled by hand, which a change may narrow', async () => {
		const { ctx, call } = session();
		const ws = ctx.ws;
		const base = (await call('create_base', { name: 'Food' })) as { id: string };
		await call('create_table', {
			base: base.id,
			name: 'Meals',
			fields: [
				{ name: 'Name', type: 'text' },
				{ name: 'kcal', type: 'number' },
				{ name: 'Photo', type: 'image' }
			]
		});
		await call('add_field', {
			base: base.id,
			table: 'Meals',
			field: { name: 'Double', type: 'formula', expression: '[kcal] * 2' }
		});
		const table = ws.tables(base.id)[0];
		const named = (ids: string[] | undefined) =>
			ids?.map((id) => ws.fields(table.id).find((field) => field.id === id)?.name);

		const { id } = (await call('create_view', {
			base: base.id,
			table: 'Meals',
			name: 'Log',
			type: 'entry',
			config: { fields: ['kcal'] }
		})) as { id: string };
		expect(named(ws.view(id)?.config.fields)).toEqual(['kcal', 'Name', 'Photo']);

		await call('update_view', {
			base: base.id,
			table: 'Meals',
			view: id,
			config: { fields: ['kcal'] }
		});
		expect(named(ws.view(id)?.config.fields)).toEqual(['kcal']);
	});

	it('keeps the numbers of a form filled or not, or lets its rows decide', async () => {
		const { ctx, call } = session();
		const made = (await call('create_table', {
			name: 'Journal',
			fields: [
				{ name: 'Date', type: 'date' },
				{ name: 'Mood', type: 'number' }
			]
		})) as { id: string; base: string };
		const at = { base: made.base, table: 'Journal' };
		const { id } = (await call('create_view', {
			...at,
			name: 'Add one',
			type: 'entry',
			config: { keep: true }
		})) as { id: string };
		expect(ctx.ws.view(id)?.config.keep).toBe(true);

		const update = (keep: unknown): Promise<unknown> =>
			call('update_view', { ...at, view: 'Add one', config: { keep } });
		expect(await update(false)).toEqual({ updated: id });
		expect(ctx.ws.view(id)?.config.keep).toBe(false);
		expect(await update('often')).toEqual({ error: expect.any(String) });
		expect(await update(null)).toEqual({ updated: id });
		expect(ctx.ws.view(id)?.config.keep).toBeUndefined();
	});

	it('groups a grid by name, describes it by name, and refuses an image field', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Séries',
			fields: [
				{ name: 'Exercise', type: 'choice', choices: ['bench press', 'dips'] },
				{ name: 'Weight', type: 'number' },
				{ name: 'Photo', type: 'image' }
			]
		})) as { id: string; base: string };
		const exercise = ctx.ws.fields(made.id)[0].id;
		const grid = ctx.ws.views(made.id).find((view) => view.type === 'grid');
		if (grid === undefined) throw new Error('no grid');
		const update = (config: unknown): Promise<unknown> =>
			call('update_view', { base: made.base, table: 'Séries', view: grid.id, config });

		expect(await update({ group: 'exercise', totals: { Weight: 'sum' } })).toEqual({
			updated: grid.id
		});
		expect(ctx.ws.view(grid.id)?.config.group).toBe(exercise);
		const described = (await call('describe_base', { base: made.base })) as {
			tables: { views: { id: string; config: unknown }[] }[];
		};
		expect(described.tables[0].views.find((view) => view.id === grid.id)?.config).toMatchObject({
			group: 'Exercise',
			totals: { Weight: 'sum' }
		});
		expect(await update({ group: 'Photo' })).toEqual({
			error: expect.stringMatching(/Photo holds images/u)
		});
		expect(await update({ group: null })).toEqual({ updated: grid.id });
		expect(ctx.ws.view(grid.id)?.config.group).toBeNull();
	});

	it('sets, describes and removes a chart goal, and keeps the axis to a date or a choice', async () => {
		const { call, ctx } = session();
		const made = (await call('create_table', {
			name: 'Meals',
			fields: [
				{ name: 'Day', type: 'date' },
				{ name: 'Kcal', type: 'number' }
			]
		})) as { id: string; base: string };
		await call('create_view', {
			base: made.base,
			table: 'Meals',
			name: 'Trend',
			type: 'chart',
			config: { x: 'Day', y: 'Kcal', agg: 'sum', goal: 2200 }
		});
		const chart = ctx.ws.views(made.id).find((view) => view.type === 'chart');
		if (chart === undefined) throw new Error('no chart');
		expect(chart.config.goal).toBe(2200);
		const described = (await call('describe_base', { base: made.base })) as {
			tables: { views: { id: string; config: unknown }[] }[];
		};
		expect(described.tables[0].views.find((view) => view.id === chart.id)?.config).toMatchObject({
			goal: 2200
		});

		const update = (config: unknown): Promise<unknown> =>
			call('update_view', { base: made.base, table: 'Meals', view: chart.id, config });
		expect(await update({ x: 'Kcal' })).toEqual({
			error: expect.stringMatching(/Kcal/u)
		});
		expect(await update({ goal: null })).toEqual({ updated: chart.id });
		expect(ctx.ws.view(chart.id)?.config.goal).toBeUndefined();
	});

	it('shows a table or a page rather than changing anything', async () => {
		const { call, actions, shown } = session();
		const made = (await call('create_table', {
			name: 'Pesées',
			fields: [{ name: 'Kg', type: 'number' }]
		})) as { id: string; entry: string };

		await call('open', { table: 'pesées' });
		await call('create_view', { table: 'Pesées', name: 'Courbe', type: 'chart', config: {} });
		await call('open', { table: 'pesées', view: 'Courbe' });
		await call('add_rows', { table: 'Pesées', rows: [{ Kg: 81 }] });
		await call('open', { table: 'pesées', view: 'Courbe' });
		await call('open', { table: 'pesées' });
		await call('open', { page: 'settings' });
		await call('export', {});
		expect(shown).toEqual([
			{ kind: 'open', table: made.id, view: made.entry },
			{ kind: 'open', table: made.id, view: made.entry },
			{ kind: 'open', table: made.id, view: made.entry },
			{ kind: 'open', table: made.id, view: null },
			{ kind: 'settings' },
			{ kind: 'export' }
		]);
		expect(await call('open', { table: 'Nowhere' })).toEqual({ error: expect.any(String) });
		expect(actions).toHaveLength(3);
	});

	it('imports an attached sheet into a new table, then appends to it by column name', async () => {
		const { call, ctx } = session({
			first: {
				kind: 'table',
				name: 'kilorep.csv',
				rows: [
					['Date', 'Exercise', 'Weight'],
					['2026-10-01', 'bench press', '80'],
					['2026-10-02', 'squat', '100']
				]
			},
			more: {
				kind: 'table',
				name: 'more.csv',
				rows: [
					['Weight', 'Exercise'],
					['85', 'bench press']
				]
			}
		});

		const made = (await call('import_file', { file: 'first' })) as { id: string };
		expect(ctx.ws.table(made.id)?.name).toBe('kilorep');
		expect(ctx.ws.rows(made.id)).toHaveLength(2);

		expect(await call('import_file', { file: 'more', table: 'kilorep' })).toMatchObject({
			added: 1
		});
		const weight = ctx.ws.fields(made.id).find((field) => field.name === 'Weight');
		expect(ctx.ws.rows(made.id).map((row) => row.data[weight?.id ?? ''])).toContain(85);
		expect(await call('import_file', { file: 'missing' })).toEqual({ error: expect.any(String) });
	});

	it('restores a backup that holds a linked table, as a table of its own', async () => {
		const from = await gym();
		const linked = from.link('Movies');
		const [title] = from.ctx.ws.fields(linked);
		const records = [
			...from.ctx.ws.records.values(),
			{
				id: 'r_alien0000000',
				kind: 'row' as const,
				base: from.base,
				parent: linked,
				data: { [title.id]: 'Alien' },
				clocks: {}
			}
		];
		const { ctx, call } = session({ backup: { kind: 'backup', name: 'torsel.json', records } });

		expect(await call('import_file', { file: 'backup' })).toEqual({ restored: records.length });

		expect(ctx.ws.rows(from.sets)).toHaveLength(1);
		expect(ctx.ws.rows(linked).map((row) => row.data[title.id])).toEqual(['Alien']);
		expect(sourceMark(ctx.ws.get(linked))).toBeNull();
		// Nothing of the source is left on it: its rows are the person's to change.
		expect(
			await call('add_rows', { base: 'Gym', table: 'Movies', rows: [{ Title: 'Heat' }] })
		).not.toHaveProperty('error');
	});

	it('counts what a restore changed, and what a table still linked kept', async () => {
		const g = await gym();
		const linked = g.link('Movies');
		const [title] = g.ctx.ws.fields(linked);
		const row = { id: 'r_alien0000000', kind: 'row' as const, base: g.base, parent: linked };
		const set = { [CREATED]: 1, [title.id]: 'Alien' };
		g.ctx.ws.stamp({ ...row, set }, new Hlc('sync').tick());
		const reps = g.ctx.ws.fields(g.sets).find((field) => field.name === 'Reps')!.id;
		const records = [...g.ctx.ws.records.values()].map((rec) => ({
			...rec,
			data: {
				...rec.data,
				...(rec.id === row.id ? { [title.id]: 'Heat' } : {}),
				...(rec.id === g.row ? { [reps]: 12 } : {})
			}
		}));
		g.ctx.sheet = () => ({ kind: 'backup', name: 'torsel.json', records });

		const before = g.actions.length;
		expect(await g.call('import_file', { file: 'backup' })).toEqual({ restored: 1, kept: 1 });
		expect(g.ctx.ws.get(row.id)?.data[title.id]).toBe('Alien');
		expect(g.ctx.ws.get(g.row)?.data[reps]).toBe(12);
		expect(await g.call('import_file', { file: 'backup' })).toEqual({ restored: 0, kept: 1 });
		expect(g.actions).toHaveLength(before + 1);
	});

	it('refuses a value longer than a cell takes, without repeating it', async () => {
		const { ctx, call } = session();
		await call('create_table', { name: 'Notes', fields: [{ name: 'Text', type: 'longtext' }] });
		const add = (length: number) =>
			call('add_rows', {
				base: ctx.ws.bases()[0].id,
				table: 'Notes',
				rows: [{ Text: 'x'.repeat(length) }]
			});
		expect(await add(MAX_CELL + 1)).toEqual({
			error: `rows[0]."Text": ${MAX_CELL + 1} characters, and a cell holds up to ${MAX_CELL}; nothing was written`
		});
		expect(await add(MAX_CELL)).not.toHaveProperty('error');
	});

	it('types each field with its format, and retypes one with what its values become', async () => {
		const { ctx, call } = session();

		await call('create_table', {
			name: 'Movies',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'Year', type: 'number', grouping: false },
				{ name: 'Rating', type: 'rating', max: 10, step: 0.5 },
				{ name: 'Price', type: 'currency', currency: 'USD' },
				{ name: 'Runtime', type: 'duration' },
				{ name: 'Genres', type: 'choices', choices: ['Drama'] },
				{ name: 'Score', type: 'number' }
			]
		});
		const table = ctx.ws.tables(ctx.ws.bases()[0].id)[0];
		const field = (name: string) =>
			ctx.ws.fields(table.id).find((candidate) => candidate.name === name);
		expect(field('Year')).toMatchObject({ type: 'number', grouping: false });
		expect(field('Rating')).toMatchObject({ type: 'rating', max: 10, step: 0.5, min: null });
		expect(field('Price')).toMatchObject({ currency: 'USD' });

		await call('add_rows', {
			base: 'Tables',
			table: 'Movies',
			rows: [
				{
					Title: 'Dune',
					Year: 2021,
					Rating: 8.5,
					Price: '$12.50',
					Runtime: '2:35:00',
					Genres: ['Drama', 'Sci-fi'],
					Score: 8
				},
				{ Title: 'Cats', Year: 2019, Rating: 2, Score: 12 }
			]
		});
		const [dune] = ctx.ws.rows(table.id);
		expect(dune.data[field('Runtime')?.id ?? '']).toBe(9300);
		expect(dune.data[field('Genres')?.id ?? '']).toEqual(['Drama', 'Sci-fi']);
		expect(field('Genres')?.choices.map((choice) => choice.name)).toEqual(['Drama', 'Sci-fi']);

		const schema = (await call('describe_base', { base: 'Tables' })) as {
			tables: { fields: Record<string, unknown>[] }[];
		};
		expect(schema.tables[0].fields.find((one) => one.name === 'Year')).toMatchObject({
			type: 'number',
			grouping: false
		});
		expect(schema.tables[0].fields.find((one) => one.name === 'Rating')).toMatchObject({
			max: 10,
			step: 0.5
		});

		expect(
			await call('update_field', {
				base: 'Tables',
				table: 'Movies',
				field: 'Score',
				type: 'rating',
				max: 10
			})
		).toEqual({ updated: field('Score')?.id, lost: 1 });
		expect(field('Score')).toMatchObject({ type: 'rating', max: 10 });
		expect(ctx.ws.rows(table.id).map((row) => row.data[field('Score')?.id ?? ''])).toEqual([
			8,
			null
		]);

		expect(
			await call('update_field', {
				base: 'Tables',
				table: 'Movies',
				field: 'Score',
				type: 'formula',
				formula: '2'
			})
		).toEqual({ updated: field('Score')?.id, lost: 1 });

		const query = (await call('query', {
			base: 'Tables',
			sql: `select count(*) as n from "Movies", json_each("Movies"."Genres") where json_each.value = 'Sci-fi'`
		})) as { rows: unknown[] };
		expect(query.rows).toEqual([[1]]);
	});
});

describe('query functions', () => {
	it('lists every function the query worker adds, and each one runs', async () => {
		const { call } = session();
		await call('create_base', { name: 'B' });
		const description = toolNamed('query')?.description ?? '';
		for (const name of ['DAYS(endDate, startDate)', 'TODAY()', 'COUNTIF(', 'REGEXMATCH(']) {
			expect(description).toContain(name);
		}
		expect(
			await call('query', {
				base: 'B',
				sql: "select DAYS('2026-11-16', '2026-08-28') as days, length(TODAY()) as today"
			})
		).toMatchObject({ rows: [[80, 10]] });
	});
});

describe('query limits', () => {
	it('stops a runaway query at its deadline', async () => {
		const { call } = session();
		await call('create_base', { name: 'B' });

		const started = Date.now();
		const answer = await call('query', {
			base: 'B',
			sql: 'with recursive c(x) as (select 1 union all select x + 1 from c) select count(*) from c'
		});

		expect(answer).toEqual({ error: expect.stringMatching(/ran past 500 ms/u) });
		expect(Date.now() - started).toBeLessThan(1500);
	});

	it('refuses a value too long to hold', async () => {
		const { call } = session();
		await call('create_base', { name: 'B' });

		expect(
			await call('query', { base: 'B', sql: `select printf('%.*c', 100000000, 'x') as v` })
		).toEqual({ error: expect.stringMatching(/too big/u) });
	});

	it('pages an answer cut by size, by rows or by cell', async () => {
		const { call } = session();
		await call('create_base', { name: 'B' });

		const big = (await call('query', {
			base: 'B',
			sql: `with recursive c(x) as (select 1 union all select x + 1 from c where x < 150) select x, printf('%.*c', 1900, 'x') as pad from c`
		})) as { rows: unknown[][]; next: number };
		expect(big.next).toBe(big.rows.length);
		expect(JSON.stringify(big.rows).length).toBeLessThan(50_000);

		const many = (await call('query', {
			base: 'B',
			sql: 'with recursive c(x) as (select 1 union all select x + 1 from c where x < 300) select x from c'
		})) as { rows: unknown[][]; next: number };
		expect(many.rows).toHaveLength(200);
		expect(many.next).toBe(200);

		const rest = (await call('query', {
			base: 'B',
			sql: 'with recursive c(x) as (select 1 union all select x + 1 from c where x < 300) select x from c',
			offset: many.next
		})) as { rows: unknown[][]; next: number | null };
		expect(rest.rows).toHaveLength(100);
		expect(rest.rows[0]).toEqual([201]);
		expect(rest.next).toBeNull();

		expect(
			await call('query', { base: 'B', sql: `select printf('%.*c', 3000, 'y') as long` })
		).toEqual({ columns: ['long'], rows: [[`${'y'.repeat(2000)}…`]], next: null, cut: 1 });

		expect(await call('query', { base: 'B', sql: "select 'a;b' as x;" })).toEqual({
			columns: ['x'],
			rows: [['a;b']],
			next: null,
			cut: 0
		});
		expect(await call('query', { base: 'B', sql: 'select 1; select 2' })).toEqual({
			error: 'one statement at a time'
		});
	});

	it('bounds a formula checked on the server', async () => {
		const { call, ctx } = session();
		await call('create_table', { name: 'T', fields: [{ name: 'N', type: 'number' }] });
		await call('add_rows', { base: ctx.ws.bases()[0].id, table: 'T', rows: [{ N: 1 }] });

		const started = Date.now();
		const answer = await call('add_field', {
			base: ctx.ws.bases()[0].id,
			table: 'T',
			name: 'Slow',
			type: 'formula',
			formula: `LENGTH(PRINTF('%.*c', 100000000, 'x'))`
		});

		expect(answer).toEqual({ error: expect.stringMatching(/too big/u) });
		expect(Date.now() - started).toBeLessThan(1500);
	});
});

async function movies(): Promise<ReturnType<typeof session> & { table: string }> {
	const s = session();
	const { id } = (await s.call('create_table', {
		name: 'Movies',
		fields: [
			{ name: 'Title', type: 'text' },
			{ name: 'Watched', type: 'date' },
			{ name: 'Rating', type: 'rating' },
			{ name: 'Year', type: 'number' },
			{ name: 'Favorite', type: 'check' },
			{ name: 'Genre', type: 'choice' }
		]
	})) as { id: string };
	return { ...s, table: id };
}

describe('row tools', () => {
	it('delete or change only rows of the named table, never its fields or views', async () => {
		const { call, ctx, actions, table } = await movies();
		const base = ctx.ws.bases()[0].id;
		const field = ctx.ws.fields(table)[0].id;
		const view = ctx.ws.views(table)[0].id;
		const before = actions.length;

		for (const id of [field, view, table]) {
			const kind = ctx.ws.live(id)?.kind;
			const refusal = `${id} is a ${kind}, not a row of Movies; rows are the "_id" column of query`;
			expect(await call('delete_rows', { base, table: 'Movies', ids: [id] })).toEqual({
				error: refusal
			});
			expect(
				await call('update_rows', {
					base,
					table: 'Movies',
					updates: [{ id, values: { Title: 'x' } }]
				})
			).toEqual({ error: refusal });
		}

		expect(actions).toHaveLength(before);
		expect(ctx.ws.live(field)).toBeDefined();
		expect(ctx.ws.live(view)).toBeDefined();
	});

	it.each([
		['Watched', 'last tuesday', /"Watched": "last tuesday" is not a date \(YYYY-MM-DD\)/u],
		['Rating', 'eight', /"Rating": "eight" is not a rating/u],
		['Rating', 9, /"Rating": 9 is not a rating from 1 to 5/u],
		['Year', 'MMXXI', /"Year": "MMXXI" is not a number/u],
		['Title', true, /"Title": true is not text/u],
		['Favorite', 'maybe', /"Favorite": "maybe" is not a check \(true or false\)/u],
		['Genre', { name: 'Drama' }, /Genre: \{"name":"Drama"\} is not a value/u]
	])('refuse the whole call when %s cannot hold %j', async (field, value, message) => {
		const { call, ctx, actions } = await movies();
		const before = actions.length;

		const added = await call('add_rows', {
			base: ctx.ws.bases()[0].id,
			table: 'Movies',
			rows: [
				{ Title: 'Heat', Year: 1995 },
				{ Title: 'Ronin', [field]: value }
			]
		});

		expect(added).toEqual({ error: expect.stringMatching(message) });
		expect((added as { error: string }).error).toMatch(/^rows\[1\]\./u);
		expect(actions).toHaveLength(before);
	});

	it('refuse an unreadable change too, and still take an empty value as a clear', async () => {
		const { call, ctx } = await movies();
		const base = ctx.ws.bases()[0].id;
		const { added } = (await call('add_rows', {
			base,
			table: 'Movies',
			rows: [{ Title: 'Heat', Year: 1995, Favorite: 'yes' }]
		})) as { added: string[] };

		expect(
			await call('update_rows', {
				base,
				table: 'Movies',
				updates: [{ id: added[0], values: { Year: 'soon' } }]
			})
		).toEqual({
			error: expect.stringMatching(/^updates\[0\]\.values\."Year": "soon" is not a number/u)
		});

		expect(
			await call('update_rows', {
				base,
				table: 'Movies',
				updates: [{ id: added[0], values: { Year: null, Title: '' } }]
			})
		).toEqual({ updated: 1 });
	});
});

describe('the language of what the assistant writes', () => {
	it('follows the request, even once the turn runs on in its stream', async () => {
		const { ctx, actions, call } = session();
		const french = new Request('http://torsel.test', {
			headers: { 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' }
		});
		await new Promise<void>((resolve) => {
			new ReadableStream({
				start() {
					void inLocale(requestLocale(french), async () => {
						await call('create_table', { name: 'Poids', fields: [{ name: 'Kg', type: 'number' }] });
						await new Promise((wait) => setTimeout(wait, 0));
						await call('add_rows', {
							base: 'Tables',
							table: 'Poids',
							rows: [{ Kg: 80 }, { Kg: 81 }]
						});
					}).then(resolve);
				}
			});
		});
		await call('add_rows', { base: 'Tables', table: 'Poids', rows: [{ Kg: 79 }] });

		expect(actions.map((action) => action.summary)).toEqual([
			'Nouvelle table « Poids »',
			'2 lignes ajoutées à Poids',
			'Add 1 row to Poids'
		]);
		const [table] = ctx.ws.tables(ctx.ws.bases()[0].id);
		expect(ctx.ws.views(table.id).map((view) => view.name)).toEqual(['Grille', 'Saisie']);
	});
});

describe('source tables', () => {
	async function sourced() {
		const s = session();
		await s.call('create_table', {
			name: 'Movies',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'Rating', type: 'number' },
				{ name: 'Notes', type: 'text' }
			]
		});
		const ws = s.ctx.ws;
		const table = ws.bases().flatMap((base) => ws.tables(base.id))[0];
		const [title, rating] = ws.fields(table.id);
		await s.call('add_rows', {
			table: 'Movies',
			base: table.base,
			rows: [{ Title: 'Alien', Rating: 4 }]
		});
		const hlc = new Hlc('conn');
		for (const change of [
			...updateRecord(ws, table.id, { [SOURCE]: { kind: 'rss' } }),
			...updateRecord(ws, title.id, { [PATH]: 'title' }),
			...updateRecord(ws, rating.id, { [PATH]: 'rating' })
		]) {
			ws.stamp(change, hlc.tick());
		}
		const row = ws.rows(table.id)[0].id;
		const written = s.actions.length;
		return { ...s, base: table.base, row, written };
	}

	it('refuses writing source values and says where to go instead', async () => {
		const s = await sourced();
		const refused = await s.call('update_rows', {
			base: s.base,
			table: 'Movies',
			updates: [{ id: s.row, values: { Title: 'Aliens', Notes: 'seen' } }]
		});
		expect(refused).toEqual({
			error:
				'"Movies" gets "Title", "Rating" from its source: change them there, or add your own field beside them'
		});
		expect(s.actions).toHaveLength(s.written);

		await s.call('update_rows', {
			base: s.base,
			table: 'Movies',
			updates: [{ id: s.row, values: { Notes: 'seen' } }]
		});
		expect(s.actions).toHaveLength(s.written + 1);
	});

	it('refuses adding and deleting rows of a source table', async () => {
		const s = await sourced();
		const rows = 'gets its rows from its source';
		expect(
			await s.call('add_rows', { base: s.base, table: 'Movies', rows: [{ Notes: 'x' }] })
		).toEqual({ error: expect.stringContaining(rows) });
		expect(await s.call('delete_rows', { base: s.base, table: 'Movies', ids: [s.row] })).toEqual({
			error: expect.stringContaining(rows)
		});
		expect(s.actions).toHaveLength(s.written);
	});

	it("refuses a source field's type and takes its format without touching its values", async () => {
		const s = await sourced();
		expect(
			await s.call('update_field', { base: s.base, table: 'Movies', field: 'Rating', type: 'text' })
		).toEqual({ error: '"Rating" in "Movies" gets its type from its source' });

		await s.call('update_field', { base: s.base, table: 'Movies', field: 'Rating', decimals: 2 });
		const changes = s.actions.at(-1)?.changes ?? [];
		expect(changes.some((change) => change.kind === 'row')).toBe(false);
		expect(changes[0].set.decimals).toBe(2);
	});
});

describe('step line', () => {
	it('names every tool in both languages', () => {
		for (const tool of TOOLS) {
			expect(catalog.en.steps[tool.name], tool.name).toBeTruthy();
			expect(catalog.fr.steps[tool.name], tool.name).toBeTruthy();
		}
	});
});

describe('image writes', () => {
	const ref = (letter: string, src?: string): ImageRef => ({
		id: letter.repeat(64),
		type: 'image/jpeg',
		w: 342,
		h: 513,
		size: 9000,
		...(src === undefined ? {} : { src })
	});

	function withImages() {
		const s = session();
		const fetched: string[] = [];
		const images: ImageHost = {
			adopt: () => null,
			async fromUrl(_, url) {
				fetched.push(url);
				if (url.includes('gone')) throw new IngestFailed('status');
				if (url.includes('busy')) throw new IngestFailed('busy', 30);
				return ref(url.includes('alien') ? 'b' : 'a', url);
			},
			fromFile(_, name) {
				if (name === 'notes.pdf') throw new IngestFailed('not-an-image');
				return name === 'receipt.jpg' ? { ...ref('c'), name } : null;
			},
			fromId: (_, id) => (id === 'd'.repeat(64) ? ref('d') : null),
			read: () => null
		};
		s.ctx.images = images;
		return { ...s, fetched };
	}

	async function posters(s: ReturnType<typeof withImages>) {
		await s.call('create_table', {
			name: 'Movies',
			fields: [
				{ name: 'Title', type: 'text' },
				{ name: 'Poster', type: 'image' }
			]
		});
		return s.ctx.ws.bases()[0].id;
	}

	it('stores a linked image, an attached file and a stored id, each fetched once', async () => {
		const s = withImages();
		const base = await posters(s);
		const dune = 'https://img.example/dune.jpg';

		const added = (await s.call('add_rows', {
			base,
			table: 'Movies',
			rows: [
				{ Title: 'Dune', Poster: dune },
				{ Title: 'Dune again', Poster: [dune, 'receipt.jpg', 'd'.repeat(64)] }
			]
		})) as { added: string[] };

		expect(s.fetched).toEqual([dune]);
		const poster = s.ctx.ws.fields(s.ctx.ws.tables(base)[0].id)[1].id;
		expect(s.ctx.ws.live(added.added[0])?.data[poster]).toEqual([ref('a', dune)]);
		expect(s.ctx.ws.live(added.added[1])?.data[poster]).toEqual([
			ref('a', dune),
			{ ...ref('c'), name: 'receipt.jpg' },
			ref('d')
		]);
	});

	it('writes nothing when one link fails, and says which', async () => {
		const s = withImages();
		const base = await posters(s);
		const before = s.actions.length;

		expect(
			await s.call('add_rows', {
				base,
				table: 'Movies',
				rows: [
					{ Poster: 'https://img.example/dune.jpg' },
					{ Poster: 'https://img.example/gone.jpg' }
				]
			})
		).toEqual({
			error:
				'rows[1]."Poster": https://img.example/gone.jpg was not stored: it answered with an error; nothing was written'
		});
		expect(
			await s.call('add_rows', { base, table: 'Movies', rows: [{ Poster: 'a poster' }] })
		).toEqual({ error: expect.stringContaining('"a poster" is not an image') });
		expect(
			await s.call('add_rows', { base, table: 'Movies', rows: [{ Poster: 'notes.pdf' }] })
		).toEqual({
			error:
				'rows[0]."Poster": notes.pdf was not stored: it is not a JPEG, PNG, WebP, GIF or AVIF image; nothing was written'
		});
		expect(s.actions.length).toBe(before);
	});

	it('refuses images where no host stores them', async () => {
		const s = withImages();
		const base = await posters(s);
		s.ctx.images = undefined;

		expect(
			await s.call('add_rows', {
				base,
				table: 'Movies',
				rows: [{ Poster: 'https://img.example/dune.jpg' }]
			})
		).toEqual({ error: 'images cannot be added from here' });
	});

	it('turns a column of links into images, a failed one lost', async () => {
		const s = withImages();
		await s.call('create_table', {
			name: 'Movies',
			fields: [{ name: 'Poster', type: 'url' }]
		});
		const base = s.ctx.ws.bases()[0].id;
		await s.call('add_rows', {
			base,
			table: 'Movies',
			rows: [
				{ Poster: 'https://img.example/alien.jpg' },
				{ Poster: 'https://img.example/gone.jpg' }
			]
		});

		expect(
			await s.call('update_field', { base, table: 'Movies', field: 'Poster', type: 'image' })
		).toEqual({ updated: expect.any(String), lost: 1 });
		const table = s.ctx.ws.tables(base)[0].id;
		const field = s.ctx.ws.fields(table)[0].id;
		expect(s.ctx.ws.rows(table).map((row) => row.data[field] ?? null)).toEqual([
			[ref('b', 'https://img.example/alien.jpg')],
			null
		]);
	});

	it('converts nothing when the fetch budget runs out', async () => {
		const s = withImages();
		await s.call('create_table', {
			name: 'Movies',
			fields: [{ name: 'Poster', type: 'url' }]
		});
		const base = s.ctx.ws.bases()[0].id;
		await s.call('add_rows', {
			base,
			table: 'Movies',
			rows: [{ Poster: 'https://img.example/busy.jpg' }]
		});

		expect(
			await s.call('update_field', { base, table: 'Movies', field: 'Poster', type: 'image' })
		).toEqual({ error: expect.stringContaining('"Poster" was not converted') });
		const table = s.ctx.ws.tables(base)[0].id;
		expect(s.ctx.ws.fields(table)[0].type).toBe('url');
	});
});

describe('what a week of use turned up', () => {
	async function meals() {
		const session_ = session();
		const { call } = session_;
		await call('create_base', { name: 'Food' });
		await call('create_table', {
			base: 'Food',
			name: 'Meals',
			fields: [
				{ name: 'Dish', type: 'text' },
				{ name: 'Meal', type: 'choice', choices: ['Dîner', 'Petit-déjeuner', 'Francaise'] },
				{ name: 'Kg', type: 'number' }
			]
		});
		const target = { base: 'Food', table: 'Meals' };
		const added = (await call('add_rows', {
			...target,
			rows: [{ Dish: 'a', Meal: 'Dîner' }]
		})) as { added: string[] };
		return { ...session_, target, row: added.added[0] };
	}

	it('renames a choice’s case or accents, in rows and view filters, and says which', async () => {
		const { call, ctx, actions, target, row } = await meals();
		await call('create_view', {
			...target,
			name: 'Evenings',
			type: 'grid',
			config: { filters: [{ field: 'Meal', op: 'any-of', value: ['Dîner'] }] }
		});
		const choices = ['DÎNER', 'Petit-déjeuner', 'Française'];

		expect(await call('update_field', { ...target, field: 'Meal', choices })).toMatchObject({
			renamed_choices: { Dîner: 'DÎNER', Francaise: 'Française' }
		});

		const field = ctx.ws.get(actions.at(-1)!.changes.find((change) => change.id !== row)!.id);
		expect(JSON.stringify(field?.data)).toContain('Française');
		const read = await call('query', { base: 'Food', sql: 'select "Meal" from "Meals"' });
		expect(read).toMatchObject({ rows: [['DÎNER']] });
		const described = JSON.stringify(await call('describe_base', { base: 'Food' }));
		expect(described).toContain('["DÎNER"]');
		expect(described).not.toContain('Dîner');
		const again = await call('update_field', { ...target, field: 'Meal', choices });
		expect(again).toEqual({ error: expect.stringContaining('nothing was changed') });
	});

	it('renames and adds choices without being sent the whole list', async () => {
		const { call, target } = await meals();
		const change = { ...target, field: 'Meal' };

		expect(
			await call('update_field', {
				...change,
				rename_choices: { diner: 'Souper' },
				add_choices: ['Goûter', 'petit dejeuner']
			})
		).toMatchObject({ renamed_choices: { Dîner: 'Souper' } });

		const { tables } = (await call('describe_base', { base: 'Food' })) as {
			tables: { fields: { name: string; choices?: { name: string }[] }[] }[];
		};
		const meal = tables[0].fields.find((field) => field.name === 'Meal');
		expect(meal?.choices?.map((choice) => choice.name)).toEqual([
			'Souper',
			'Petit-déjeuner',
			'Francaise',
			'Goûter'
		]);
		const read = await call('query', { base: 'Food', sql: 'select "Meal" from "Meals"' });
		expect(read).toMatchObject({ rows: [['Souper']] });

		expect(await call('update_field', { ...change, rename_choices: { Brunch: 'Lunch' } })).toEqual({
			error: expect.stringContaining('no choice "Brunch"')
		});
		expect(await call('update_field', { ...change, rename_choices: { Souper: 'goûter' } })).toEqual(
			{ error: expect.stringContaining('is a choice already') }
		);
		expect(
			await call('update_field', { ...change, choices: ['Souper'], add_choices: ['x'] })
		).toEqual({ error: expect.stringContaining('give choices, or') });
	});

	it('refuses to answer updated when nothing changes', async () => {
		const { call, actions, target, row } = await meals();
		await call('create_view', { ...target, name: 'All', type: 'grid' });
		const before = actions.length;
		const nothing = { error: expect.stringContaining('nothing was changed') };

		expect(
			await call('update_rows', { ...target, updates: [{ id: row, values: { Meal: 'diner' } }] })
		).toEqual({ updated: 0 });
		expect(
			await call('update_field', {
				...target,
				field: 'Meal',
				choices: ['Dîner', 'Petit-déjeuner', 'Francaise']
			})
		).toEqual(nothing);
		expect(await call('update_view', { ...target, view: 'All', name: 'All' })).toEqual(nothing);
		const table = (await call('describe_base', { base: 'Food' })) as { tables: { id: string }[] };
		expect(await call('rename', { id: table.tables[0].id, name: 'Meals' })).toEqual(nothing);
		expect(actions).toHaveLength(before);
	});

	it('lets a later update of the same row put a value back', async () => {
		const { call, target, row } = await meals();

		const updates = [
			{ id: row, values: { Dish: 'b' } },
			{ id: row, values: { Dish: 'a' } }
		];
		await call('update_rows', { ...target, updates });

		const read = await call('query', { base: 'Food', sql: 'select "Dish" from "Meals"' });
		expect(read).toMatchObject({ rows: [['a']] });
	});

	it('gives a field back a choice its rows still hold', async () => {
		const { call, actions, target, row } = await meals();
		await call('update_field', { ...target, field: 'Meal', choices: ['Francaise'] });
		const before = actions.length;

		const updates = [{ id: row, values: { Meal: 'Dîner' } }];
		expect(await call('update_rows', { ...target, updates })).toMatchObject({
			updated: 0,
			new_choices: { Meal: ['Dîner'] }
		});

		expect(actions).toHaveLength(before + 1);
		expect(JSON.stringify(await call('describe_base', { base: 'Food' }))).toContain('Dîner');
	});

	it('renames nothing in a field retyped away from choices', async () => {
		const { call, target } = await meals();
		await call('update_field', { ...target, field: 'Meal', type: 'text' });

		const choices = ['diner'];
		expect(
			await call('update_field', { ...target, field: 'Meal', type: 'choice', choices })
		).not.toHaveProperty('error');
	});

	it('names the formulas still comparing with a spelling just renamed', async () => {
		const { call, target } = await meals();
		await call('add_field', {
			...target,
			name: 'Evening',
			type: 'formula',
			formula: `"Meal" = 'Dîner'`
		});
		await call('create_view', {
			...target,
			name: 'Late',
			type: 'grid',
			config: { filters: [{ field: null, op: 'formula', value: `"Meal" = 'Dîner'` }] }
		});

		const choices = ['DÎNER', 'Petit-déjeuner', 'Francaise'];
		expect(await call('update_field', { ...target, field: 'Meal', choices })).toMatchObject({
			formulas_to_check: ['Meals: Evening', 'Meals: Late']
		});
	});

	it('refuses to rename the choices a link fills', async () => {
		const { call, ctx, target } = await meals();
		const table = ctx.ws.tables(ctx.ws.bases()[0].id)[0].id;
		const meal = ctx.ws.fields(table).find((field) => field.name === 'Meal')!.id;
		ctx.ws.stamp(updateRecord(ctx.ws, meal, { [PATH]: 'meal' })[0], new Hlc('ai').tick());

		const choices = ['DÎNER', 'Petit-déjeuner', 'Francaise'];
		expect(await call('update_field', { ...target, field: 'Meal', choices })).toEqual({
			error: expect.stringContaining('filled by its link')
		});
	});

	it('lands a choice written without its hyphen or with other spacing on the existing one', async () => {
		const { call, target } = await meals();

		const added = await call('add_rows', {
			...target,
			rows: [{ Meal: 'petit dejeuner' }, { Meal: 'PetitDéjeuner' }, { Meal: 'petit  -  déjeuner' }]
		});

		expect(added).not.toHaveProperty('new_choices');
		const read = await call('query', {
			base: 'Food',
			sql: `select count(*) from "Meals" where "Meal" = 'Petit-déjeuner'`
		});
		expect(read).toMatchObject({ rows: [[3]] });
	});

	it('says when a new table or field differs from another by case or accents only', async () => {
		const { call, target } = await meals();

		expect(
			await call('create_table', {
				base: 'Food',
				name: 'méals',
				fields: [{ name: 'Dish', type: 'text' }]
			})
		).toMatchObject({ alike: [{ name: 'méals', existing: 'Meals' }] });
		expect(await call('add_field', { ...target, name: 'Dïsh', type: 'text' })).toMatchObject({
			alike: [{ name: 'Dïsh', existing: 'Dish' }]
		});
		expect(await call('add_field', { ...target, name: 'Note', type: 'text' })).not.toHaveProperty(
			'alike'
		);
	});

	it('refuses a number with a stray space rather than join its digits', async () => {
		const { call, target } = await meals();

		expect(await call('add_rows', { ...target, rows: [{ Kg: '81 6' }] })).toEqual({
			error: expect.stringContaining('81 6')
		});
		await call('add_rows', { ...target, rows: [{ Kg: '1 234,5' }] });

		const read = await call('query', {
			base: 'Food',
			sql: 'select "Kg" from "Meals" where "Kg" is not null'
		});
		expect(read).toMatchObject({ rows: [[1234.5]] });
	});
});
