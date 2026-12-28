import { createTable, createView, addField, insertRows } from '../core/actions.ts';
import type { DefaultNames, FieldSpec } from '../core/actions.ts';
import { SEEDED } from '../core/clock.ts';
import { scopeOf, toStored } from '../core/formula.ts';
import type { Change, Value, ViewConfig } from '../core/model.ts';
import { defaultSource } from '../core/options.ts';
import { Workspace } from '../core/workspace.ts';
import { nextChoice } from '../ui/colors.ts';
import { discover, type Lang, type Table } from './data.ts';

// Fixed ids: an account holds at most one of each, whichever device made it.
export const DISCOVER = 'b_discover';
export const OWN = 'b_home';

/** The examples and an empty space of one's own beside them, to be stamped with `SEEDED`. */
export function discoverChanges(
	lang: Lang,
	names: DefaultNames,
	pictures: Record<string, Value>,
	today = new Date()
): Change[] {
	const spec = discover(lang, today);
	const ws = new Workspace();
	const changes: Change[] = [];
	const add = (made: Change[]) => {
		for (const change of made) ws.stamp(change, SEEDED);
		changes.push(...made);
	};
	const base = (id: string, name: string, order: number): Change => ({
		id,
		kind: 'base',
		base: id,
		parent: '',
		set: { name, order }
	});
	add([base(OWN, spec.own, 0), base(DISCOVER, spec.space, 1)]);

	const tables = new Map<string, string>();
	const fieldId = (table: string, name: string): string =>
		ws.fields(table).find((field) => field.name === name)!.id;
	const fieldSpec = ({ target, formula: _later, choices, ...field }: Table['fields'][number]) => ({
		...field,
		...(target !== undefined && { target: tables.get(target)! }),
		...(choices !== undefined && {
			choices: choices.reduce<NonNullable<FieldSpec['choices']>>(
				(made, choice) => [
					...made,
					typeof choice === 'string' ? nextChoice(made, choice) : choice
				],
				[]
			)
		})
	});

	// A link names its row by the title: the tables it points to come first in `spec.tables`.
	const titles = new Map<string, Map<unknown, string>>();
	for (const table of spec.tables) {
		const made = createTable(ws, DISCOVER, table.name, table.fields.map(fieldSpec), () => []);
		add(made.changes);
		tables.set(table.name, made.id);
		const rows = table.rows.map((row) =>
			Object.fromEntries(
				table.fields.map(({ name, target }) => {
					const value =
						name === table.pictures?.field
							? pictures[table.pictures.files[row[table.fields[0]!.name] as string]!]
							: row[name];
					return [
						fieldId(made.id, name),
						target === undefined ? value : titles.get(target)!.get(value)
					];
				})
			)
		);
		const inserted = insertRows(ws, made.id, rows);
		add(inserted.changes);
		titles.set(
			table.name,
			new Map(inserted.ids.map((id, at) => [table.rows[at]![table.fields[0]!.name], id]))
		);
	}

	for (const table of spec.tables) {
		const id = tables.get(table.name)!;
		for (const { formula, ...field } of table.computed ?? []) {
			const expr = toStored(formula!, scopeOf(ws, id));
			add(addField(ws, id, { ...field, target: null, choices: undefined, expr }).changes);
		}
	}

	for (const table of spec.tables) {
		const id = tables.get(table.name)!;
		for (const view of table.views) {
			add(
				createView(ws, id, {
					name: view.name ?? names.views[view.type],
					type: view.type,
					config: configOf(ws, id, view.config ?? {}, tables)
				}).changes
			);
		}
	}

	return changes;
}

const ONE = ['group', 'title', 'cover', 'x', 'y'];
const MANY = ['fields', 'show', 'match', 'daily'];

/** A view's settings with every field and table named in them turned into its id. */
function configOf(
	ws: Workspace,
	table: string,
	config: Record<string, unknown>,
	tables: Map<string, string>
): ViewConfig {
	const named = (of: string, name: unknown) =>
		ws.fields(of).find((field) => field.name === name)?.id ?? (name as null);
	const own = (name: unknown) => named(table, name);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(config)) {
		if (ONE.includes(key)) out[key] = own(value);
		else if (MANY.includes(key)) out[key] = (value as string[]).map(own);
		else if (key === 'totals') {
			out[key] = Object.fromEntries(
				Object.entries(value as object).map(([name, total]) => [own(name), total])
			);
		} else if (key === 'sort' || key === 'filters') {
			out[key] = (value as { field: string }[]).map((item) => ({ ...item, field: own(item.field) }));
		} else if (key === 'colors') {
			type Rule = {
				when?: { field: string | null; op: string; value: unknown };
				choices?: string;
				scale?: string;
				color?: string;
			};
			out[key] = (value as Rule[]).map(({ when, choices, scale, color }) => ({
				...(color !== undefined && { color }),
				...(choices !== undefined && { choices: own(choices) }),
				...(scale !== undefined && { scale: own(scale) }),
				...(when !== undefined && {
					when:
						when.op === 'formula'
							? { ...when, value: toStored(when.value as string, scopeOf(ws, table)) }
							: { ...when, field: own(when.field) }
				})
			}));
		} else if (key === 'source') {
			const source = value as {
				field: string;
				table: string;
				where: { field: string; equals: string };
				starts: { field: string; from: string }[];
			};
			const other = tables.get(source.table)!;
			out[key] = {
				...defaultSource(ws, ws.field(own(source.field)!)!, other),
				where: { field: named(other, source.where.field), equals: own(source.where.equals) },
				starts: source.starts.map((start) => ({
					field: own(start.field),
					from: named(other, start.from)
				}))
			};
		} else out[key] = value;
	}
	return out as ViewConfig;
}
