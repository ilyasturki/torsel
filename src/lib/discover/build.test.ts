import { existsSync } from 'node:fs';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { app } from '../client/app.svelte.ts';
import { sortsOf, type Value } from '../core/model.ts';
import { todayIso } from '../core/values.ts';
import names from '../i18n/names.ts';
import { discoverChanges } from './build.ts';
import { DISCOVER, OWN } from './ids.ts';
import { discover } from './data.ts';

vi.hoisted(() => {
	const same = <T>(value: T): T => value;
	Object.assign(globalThis, { $state: Object.assign(same, { raw: same }) });
});

const LANGS = ['en', 'fr'] as const;

const today = new Date();

const picture = (at: number): Value => [
	{ id: String(at).padStart(64, '0'), type: 'image/webp', w: 10, h: 10, size: 1 }
];

beforeAll(async () => {
	await app.openSample((ws, commit) => {
		for (const lang of LANGS) {
			const pictures = Object.fromEntries(
				discover(lang, today)
					.tables.flatMap((table) => Object.values(table.pictures?.files ?? {}))
					.map((file, at) => [file, picture(at)])
			);
			commit(discoverChanges(lang, names[lang], pictures, today));
		}
	});
});

describe.each(LANGS)('the examples in %s', (lang) => {
	const spec = discover(lang, today);
	const made = (name: string) => app.ws.tables(DISCOVER).find((table) => table.name === name)!;

	it('show photos that are in the folder', () => {
		for (const file of spec.tables.flatMap((table) => Object.values(table.pictures?.files ?? {}))) {
			expect(existsSync(new URL(`./pictures/${file}.webp`, import.meta.url)), file).toBe(true);
		}
	});

	it('stand beside an empty space of one’s own', () => {
		expect(app.ws.tables(OWN)).toEqual([]);
		for (const table of spec.tables) expect(made(table.name), table.name).toBeDefined();
	});

	it('open on their rows', () => {
		for (const table of spec.tables) {
			expect(app.ws.views(made(table.name).id)[0]?.type, table.name).toBe('grid');
		}
	});

	it('fill every cell their rows name, links and pictures included', () => {
		for (const table of spec.tables) {
			const { id } = made(table.name);
			const rows = app.ws.rows(id);
			expect(rows.length, table.name).toBe(table.rows.length);
			for (const field of app.ws.fields(id)) {
				const source = table.fields.find((one) => one.name === field.name);
				if (source === undefined) continue;
				const pictured = field.name === table.pictures?.field;
				const given = table.rows.filter((row) => pictured || row[field.name] !== undefined);
				const held = rows.filter((row) => (row.data[field.id] ?? null) !== null);
				expect(held.length, `${table.name}.${field.name}`).toBe(given.length);
				if (field.type !== 'link') continue;
				for (const row of held) {
					const linked = app.ws.live(row.data[field.id] as string);
					expect(linked?.parent, `${table.name}.${field.name}`).toBe(field.target);
				}
			}
		}
	});

	it('work out every formula', () => {
		for (const table of spec.tables) {
			const { id } = made(table.name);
			const rows = app.computed(id);
			expect([...app.formulaProblems(id)], table.name).toEqual([]);
			for (const field of app.ws.fields(id).filter((one) => one.type === 'formula')) {
				expect(
					[...rows.values()].some((row) => row[field.id] !== null),
					`${table.name}.${field.name}`
				).toBe(true);
			}
		}
	});

	it('name only fields they have in their views', () => {
		for (const table of spec.tables) {
			const { id } = made(table.name);
			const has = (field: string | null | undefined) =>
				expect(field == null || app.ws.field(field) !== undefined, `${table.name} ${field}`).toBe(
					true
				);
			for (const { config } of app.ws.views(id)) {
				[config.group, config.title, config.cover, config.x, config.y].forEach(has);
				[config.show, config.match, config.daily].flatMap((list) => list ?? []).forEach(has);
				Object.keys(config.totals ?? {}).forEach(has);
				sortsOf(config).forEach((key) => has(key.field));
				for (const rule of config.colors ?? []) {
					has('choices' in rule ? rule.choices : 'scale' in rule ? rule.scale : rule.when.field);
				}
			}
		}
	});

	it('are dated up to today', () => {
		for (const table of spec.tables) {
			const { id } = made(table.name);
			const day = app.ws.fields(id).find((field) => field.type === 'date' && field.name === 'Date');
			if (day === undefined) continue;
			const dates = app.ws.rows(id).map((row) => row.data[day.id] as string);
			expect(dates.sort().at(-1)! <= todayIso(today), table.name).toBe(true);
			expect(dates.length, table.name).toBeGreaterThan(100);
		}
	});
});
