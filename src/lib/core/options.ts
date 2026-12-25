import { defaultMatch, entryFields } from './actions.ts';
import { blank } from './entry.ts';
import { counterField, dayField, fold, titleOf } from './form.ts';
import type { ChoiceSource, FieldDef, Rec, Value, ViewConfig } from './model.ts';
import { isNumeric } from './model.ts';
import { todayIso } from './values.ts';
import type { Workspace } from './workspace.ts';
import { createdAt } from './workspace.ts';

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
export function sourceOptions(
	ws: Workspace,
	source: ChoiceSource,
	scope: string,
	rows: readonly Rec[] = ws.rows(source.table)
): Option[] {
	const named = ws.field(source.name);
	if (named === undefined) return [];
	const scoped = source.where !== undefined && ws.field(source.where.equals) !== undefined;
	const where = scoped ? ws.field(source.where!.field) : undefined;
	const count = source.count === undefined ? undefined : ws.field(source.count);
	const found = new Map<string, Option>();
	for (const row of rows) {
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

/** The value of `field` that shows as `name`, spelled as its own choice is; null where a link has no such row yet. */
export function valueFor(ws: Workspace, field: FieldDef, name: string): Value {
	if (field.type !== 'link') {
		return field.choices.find((choice) => sameName(choice.name, name))?.name ?? name;
	}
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

/** Whether the next row usually repeats the last one of its key: sets, a plan, options from another table, or several rows a day for one key. */
export function repeatsRows(ws: Workspace, tableId: string, config: ViewConfig): boolean {
	const all = ws.fields(tableId);
	const { source } = config;
	if (source && ws.table(source.table) && all.some((field) => field.id === source.field)) {
		return true;
	}
	const rows = ws.rows(tableId);
	const fields = entryFields(all, config);
	const keys = (config.match ?? defaultMatch(fields, rows)).filter((id) =>
		fields.some((field) => field.id === id)
	);
	if (keys.length > 1) return true;

	const axes = ws.views(tableId).flatMap((view) => (view.type === 'chart' ? [view.config.x] : []));
	const day = dayField(all, rows, axes);
	const others = fields.filter((field) => field.id !== day?.id && !keys.includes(field.id));
	const title = titleOf(others, rows);
	const named = title === undefined ? keys : [title.id];
	if (named.length === 0) return false;
	const groups = new Map<string, number>();
	for (const row of rows) {
		if (named.some((id) => blank(row.data[id]))) continue;
		const value = day && row.data[day.id];
		const date = typeof value === 'string' ? value : todayIso(new Date(createdAt(row)));
		const key = JSON.stringify([date.slice(0, 10), ...named.map((id) => row.data[id])]);
		groups.set(key, (groups.get(key) ?? 0) + 1);
	}
	const several = [...groups.values()].filter((count) => count > 1).length;
	return several > 1 && several * 2 > groups.size;
}

const SAMPLE = 500;

/** How many of the names `field` already holds `other` holds too. */
function shared(ws: Workspace, field: FieldDef, other: FieldDef): number {
	const rows = ws.rows(field.table).slice(-SAMPLE);
	const held = [
		...field.choices.map((choice) => choice.name),
		...rows.map((row) => nameOf(ws, field, row.data[field.id]))
	];
	const ours = new Set(held.map(fold).filter((name) => name !== ''));
	const theirs = ws.rows(other.table).map((row) => fold(nameOf(ws, other, row.data[other.id])));
	return new Set(theirs.filter((name) => ours.has(name))).size;
}

/** Their field naming what `field` holds: by the values first, then by its name. */
function namedBy(
	ws: Workspace,
	field: FieldDef,
	target: string
): { named: FieldDef | undefined; matches: number } {
	const theirs = ws.fields(target);
	const scored = theirs
		.filter((other) => ['text', 'choice', 'link'].includes(other.type))
		.map((other) => ({ named: other, matches: shared(ws, field, other) }))
		.toSorted((a, b) => b.matches - a.matches);
	if (scored.length > 0 && scored[0].matches > 0) return scored[0];
	const named =
		theirs.find((other) => alike(other, field)) ?? ws.primaryField(target) ?? theirs.at(0);
	return { named, matches: 0 };
}

/** The table among `targets` whose rows best name what `field` holds, else the one with the most fields alike. */
export function bestSource(ws: Workspace, field: FieldDef, targets: string[]): string | undefined {
	const ours = ws.fields(field.table);
	const score = (target: string): number[] => [
		namedBy(ws, field, target).matches,
		field.target === target ? 1 : 0,
		ws.fields(target).filter((other) => ours.some((own) => alike(own, other))).length
	];
	return targets
		.map((target) => ({ target, score: score(target) }))
		.toSorted((a, b) => {
			const at = a.score.findIndex((value, index) => value !== b.score[index]);
			return at === -1 ? 0 : b.score[at] - a.score[at];
		})
		.at(0)?.target;
}

/** A source for `field` out of `target`, matched up by the fields' names. */
export function defaultSource(
	ws: Workspace,
	field: FieldDef,
	target: string
): ChoiceSource | undefined {
	const counter = counterBy(ws, field);
	const theirs = ws.fields(target);
	const { named } = namedBy(ws, field, target);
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
