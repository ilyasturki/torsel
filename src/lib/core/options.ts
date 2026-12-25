import { counterField, dayField, fold } from './form.ts';
import type { ChoiceSource, FieldDef, Rec, Value } from './model.ts';
import { isNumeric } from './model.ts';
import type { Workspace } from './workspace.ts';

/** A value as a person reads it, which is how two tables are matched. */
export function nameOf(ws: Workspace, field: FieldDef, value: Value | undefined): string {
	if (value === null || value === undefined) return '';
	if (field.type === 'link' && typeof value === 'string') return ws.rowTitle(value).trim();
	return String(Array.isArray(value) ? value.join(', ') : value).trim();
}

export const sameName = (a: string, b: string): boolean => fold(a) === fold(b);

export type Option = {
	name: string;
	/** Absent on one picked outside the source's rows. */
	row?: Rec;
	planned: number;
};

/** The source's rows within `scope`, in its own order, one per name. */
export function sourceOptions(ws: Workspace, source: ChoiceSource, scope: string): Option[] {
	const named = ws.field(source.name);
	if (named === undefined) return [];
	const where = source.where === undefined ? undefined : ws.field(source.where.field);
	const count = source.count === undefined ? undefined : ws.field(source.count);
	const found = new Map<string, Option>();
	for (const row of ws.rows(source.table)) {
		if (where !== undefined && !sameName(nameOf(ws, where, row.data[where.id]), scope)) continue;
		const name = nameOf(ws, named, row.data[named.id]);
		if (name === '' || found.has(fold(name))) continue;
		const planned = count === undefined ? 1 : Math.round(Number(row.data[count.id]) || 1);
		found.set(fold(name), { name, row, planned: Math.max(1, planned) });
	}
	return [...found.values()];
}

/** What a field starts from when no row has a value yet; "6-10" starts a number at 6. */
export function startValue(
	ws: Workspace,
	field: FieldDef,
	from: FieldDef,
	value: Value | undefined
): Value {
	if (!isNumeric(field.type)) return nameOf(ws, from, value) || null;
	if (typeof value === 'number') return value;
	const number = Number.parseFloat(String(value ?? '').replace(',', '.'));
	return Number.isFinite(number) ? number : null;
}

/** The value of `field` that shows as `name`; null where a link has no such row yet. */
export function valueFor(ws: Workspace, field: FieldDef, name: string): Value {
	if (field.type !== 'link') return name;
	if (field.target === null) return null;
	return ws.rows(field.target).find((row) => sameName(ws.rowTitle(row.id), name))?.id ?? null;
}

/** "Série" and "Séries" name the same thing. */
const alike = (a: FieldDef, b: FieldDef): boolean =>
	fold(a.name).replace(/s$/u, '') === fold(b.name).replace(/s$/u, '');

/** The table's field that numbers the rows of one `field` in a day, if any. */
export function counterBy(ws: Workspace, field: FieldDef): FieldDef | undefined {
	const fields = ws.fields(field.table);
	const rows = ws.rows(field.table);
	const day = dayField(fields, rows, []);
	const others = fields.filter((other) => other.id !== field.id);
	return counterField(others, [field], rows, (row) =>
		String(row.data[day?.id ?? ''] ?? '').slice(0, 10)
	);
}

/** A source for `field` out of `target`, matched up by the fields' names. */
export function defaultSource(
	ws: Workspace,
	field: FieldDef,
	target: string
): ChoiceSource | undefined {
	const counter = counterBy(ws, field);
	const theirs = ws.fields(target);
	const named =
		theirs.find((other) => alike(other, field)) ?? ws.primaryField(target) ?? theirs.at(0);
	if (named === undefined) return undefined;
	const source: ChoiceSource = { field: field.id, table: target, name: named.id };
	const ours = ws.fields(field.table).filter((other) => other.id !== field.id);
	const free = theirs.filter((other) => other.id !== named.id);
	for (const own of ours) {
		if (!['choice', 'link', 'text'].includes(own.type)) continue;
		const match = free.find((other) => alike(other, own));
		if (match === undefined) continue;
		source.where = { field: match.id, equals: own.id };
		break;
	}
	const count = counter && free.find((other) => other.type === 'number' && alike(other, counter));
	if (count !== undefined) source.count = count.id;
	const starts = ours.flatMap((own) => {
		if (!isNumeric(own.type) || own.id === counter?.id) return [];
		const match = free.find((other) => other.id !== count?.id && alike(other, own));
		return match === undefined ? [] : [{ field: own.id, from: match.id }];
	});
	if (starts.length > 0) source.starts = starts;
	return source;
}
