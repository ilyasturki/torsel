import { cellText, cellValue, type Computed } from '#lib/views/grid.ts';
import type { FieldDef, TableDef, Value, ViewDef } from '#lib/core/model.ts';
import { hasChoices, isDated } from '#lib/core/model.ts';
import type { Workspace } from '#lib/core/workspace.ts';

export type Found =
	| { kind: 'table'; table: TableDef }
	| { kind: 'view'; table: TableDef; view: ViewDef; name: string }
	| { kind: 'column'; table: TableDef; field: FieldDef }
	| {
			kind: 'value';
			table: TableDef;
			field: FieldDef;
			text: string;
			rows: string[];
			values: Value[];
	  };

const SHOWN = 12;
const PER_COLUMN = 5;

/** Case and accents aside, keeping each letter where it was so that a match can be marked. */
export const bare = (text: string): string =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

function valuesIn(
	ws: Workspace,
	table: TableDef,
	field: FieldDef,
	computed: Computed,
	needle: string
): Found[] {
	if (field.type === 'image' || field.type === 'check') return [];
	const found = new Map<string, { rows: string[]; values: Value[] }>();
	for (const row of ws.rows(table.id)) {
		const value = cellValue(row, field, computed);
		if (value === null || value === undefined || value === '') continue;
		// A cell holding several names is found by each of them.
		for (const item of Array.isArray(value) ? value : [value]) {
			const text =
				field.type === 'link'
					? ws.rowTitle(String(item))
					: cellText(ws, field, hasChoices(field.type) ? String(item) : (item as Value));
			if (!bare(text).includes(needle)) continue;
			const known = found.get(text) ?? { rows: [], values: [] };
			const stored = isDated(field.type) ? String(item).slice(0, 10) : (item as Value);
			if (!known.values.includes(stored)) known.values.push(stored);
			known.rows.push(row.id);
			found.set(text, known);
		}
	}
	return [...found]
		.slice(0, PER_COLUMN)
		.map(([text, held]) => ({ kind: 'value', table, field, text, ...held }));
}

/** This table's displays, columns and values, then the other tables, the nearest first. */
export function search(
	ws: Workspace,
	{
		query,
		tableId,
		scope,
		names,
		computed
	}: {
		query: string;
		tableId: string;
		/** « all », « table », or the one column searched. */
		scope: string;
		/** A table's displays by name, those the screen offers. */
		names: (tableId: string) => { view: ViewDef; name: string }[];
		computed: (tableId: string) => Computed;
	}
): Found[] {
	const needle = bare(query.trim());
	const here = ws.table(tableId);
	if (needle === '' || here === undefined) return [];
	const matches = (text: string) => bare(text).includes(needle);
	const out: Found[] = [];
	const column = scope !== 'all' && scope !== 'table' ? scope : null;
	const inside = (table: TableDef) => {
		const fields = ws.fields(table.id).filter((field) => column === null || field.id === column);
		if (column === null) {
			for (const { view, name } of names(table.id)) {
				if (matches(name)) out.push({ kind: 'view', table, view, name });
			}
			for (const field of fields) {
				if (matches(field.name)) out.push({ kind: 'column', table, field });
			}
		}
		const cells = computed(table.id);
		for (const field of fields) out.push(...valuesIn(ws, table, field, cells, needle));
	};
	inside(here);
	if (scope === 'all') {
		const others = ws
			.everyBase()
			.sort((a, b) => Number(b.id === here.space) - Number(a.id === here.space))
			.flatMap((base) => ws.tables(base.id))
			.filter((table) => table.id !== here.id);
		for (const table of others) {
			if (out.length >= SHOWN) break;
			if (matches(table.name)) out.push({ kind: 'table', table });
			inside(table);
		}
	}
	return out.slice(0, SHOWN);
}
