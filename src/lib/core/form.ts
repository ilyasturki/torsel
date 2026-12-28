import { doneRows } from './actions.ts';
import { sameValue, blank } from './entry.ts';
import { isDated } from './model.ts';
import type { FieldDef, Rec, Value } from './model.ts';
import { freshValue, todayIso } from './values.ts';
import { createdAt } from './workspace.ts';

const DESCRIPTIVE = new Set([
	'text',
	'number',
	'choice',
	'choices',
	'link',
	'url',
	'email',
	'phone'
]);

const usualIn = (field: FieldDef, rows: Rec[]): boolean =>
	rows.filter((row) => !blank(row.data[field.id])).length * 2 > rows.length;

// Names, accents folded, of a date that is about another day than the one the row is added.
const ANOTHER_DAY =
	/\b(fin|end|due|deadline|limite|echeance|expir\w*|retour|return|naissance|birth\w*|anniversaire)\b/u;

const TEN_YEARS = 10 * 365 * 86_400_000;

function anotherDay(field: FieldDef, rows: Rec[]): boolean {
	if (ANOTHER_DAY.test(fold(field.name))) return true;
	let held = 0;
	let off = 0;
	for (const row of rows) {
		const value = row.data[field.id];
		if (typeof value !== 'string' || value === '') continue;
		const day = value.slice(0, 10);
		const added = createdAt(row);
		held += 1;
		if (day > todayIso(new Date(added)) || day < todayIso(new Date(added - TEN_YEARS))) off += 1;
	}
	return off * 2 > held;
}

/** The date that says which day a row is: the first chart axis (`axes`) that can, else the first date field that can. */
export function dayField(
	fields: FieldDef[],
	rows: Rec[],
	axes: (string | null | undefined)[]
): FieldDef | undefined {
	const dates = fields.filter((field) => isDated(field.type) && !anotherDay(field, rows));
	return dates.find((field) => axes.includes(field.id)) ?? dates[0];
}

/** What dates a row added `now` when the form shows no `day`: nothing where a source fills it or the row already holds one. */
export function hiddenDay(
	day: FieldDef | undefined,
	row: Record<string, Value>,
	shown: FieldDef[],
	locked: ReadonlySet<string>,
	now: Date = new Date()
): Record<string, Value> {
	if (day === undefined || day.id in row || locked.has(day.id)) return {};
	return shown.some((field) => field.id === day.id) ? {} : { [day.id]: freshValue(day, now) };
}

/** The field that names a row: the first text one most rows fill, so a stray note is not a name. */
export function titleOf(fields: FieldDef[], rows: Rec[]): FieldDef | undefined {
	return fields.find(
		(field) => field.type === 'text' && (rows.length === 0 || usualIn(field, rows))
	);
}

export function formOrder(fields: FieldDef[], title: FieldDef | undefined): FieldDef[] {
	return title === undefined ? fields : [title, ...fields.filter((field) => field.id !== title.id)];
}

/** What − and + move by when the field sets no step, read off what the column holds. */
export function stepOf(field: FieldDef, rows: Rec[]): number {
	if (field.step) return field.step;
	if (field.type === 'currency') return 1;
	const values = rows
		.map((row) => row.data[field.id])
		.filter((value) => typeof value === 'number')
		.slice(-200);
	if (values.length === 0) return field.decimals ? 10 ** -field.decimals : 1;

	const median = values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
	const share = (step: number): number =>
		values.filter((value) => Math.abs(value / step - Math.round(value / step)) < 1e-6).length /
		values.length;
	if (median >= 100 && share(10) >= 0.75) return 10;
	if (values.every(Number.isInteger)) return 1;
	if (median >= 5 && share(2.5) >= 0.75) return 2.5;
	return share(1) >= 0.9 ? 1 : 0.1;
}

/** A number that counts the rows of one day and `keys`: a set, a serving. `rows` come as logged. */
export function counterField(
	fields: FieldDef[],
	keys: FieldDef[],
	rows: Rec[],
	dayOf: (row: Rec) => string
): FieldDef | undefined {
	let found: FieldDef | undefined;
	let closest = Infinity;
	for (const field of fields) {
		if (field.type !== 'number') continue;
		const groups = new Map<string, number[]>();
		for (const row of rows) {
			const value = row.data[field.id];
			if (blank(value)) continue;
			const key = JSON.stringify([dayOf(row), ...keys.map((other) => row.data[other.id])]);
			groups.set(key, [...(groups.get(key) ?? []), Number(value)]);
		}
		const several = [...groups.values()].filter((values) => values.length > 1);
		// A lone pair says too little.
		if (several.length < 2 && !((several[0]?.length ?? 0) > 2)) continue;
		// Low distinct reps such as 5 3 1 would pass below, and be overwritten by a count.
		if (!several.some((values) => values.every((value, at) => value === at + 1))) continue;
		let rising = 0;
		for (const values of several) {
			for (let at = 1; at < values.length; at += 1)
				rising += Math.sign(values[at] - values[at - 1]);
		}
		if (rising <= 0) continue;
		// How far past its size each counting group reaches: reps and weights reach far.
		const reaches = several.flatMap((values) => {
			const sorted = values.toSorted((a, b) => a - b);
			const reach = sorted[sorted.length - 1] - sorted.length;
			const counts = sorted.every(
				(value, at) => Number.isInteger(value) && value > (sorted[at - 1] ?? 0)
			);
			return counts && reach <= 2 ? [reach] : [];
		});
		if (reaches.length < several.length * 0.8) continue;
		const mean = reaches.reduce((sum, reach) => sum + reach, 0) / reaches.length;
		if (mean < closest) [found, closest] = [field, mean];
	}
	return found;
}

export function nextCount(counter: FieldDef, rows: Rec[]): number {
	return rows.reduce((most, row) => Math.max(most, Number(row.data[counter.id]) || 0), 0) + 1;
}

/** Case and accents aside, the way a person searches. */
export function fold(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
}

/** The column's past values a word of which starts as typed, newest first, each with its latest row. */
export function suggest(
	newest: Rec[],
	field: FieldDef,
	query: string,
	max = 4
): { value: string; row: Rec }[] {
	const needle = fold(query);
	if (needle.length < 2) return [];
	const found = new Map<string, { value: string; row: Rec }>();
	for (const row of newest) {
		const value = row.data[field.id];
		if (typeof value !== 'string') continue;
		const folded = fold(value);
		if (found.has(folded)) continue;
		if (folded.startsWith(needle) || folded.split(/[\s,'’-]+/u).some((w) => w.startsWith(needle))) {
			found.set(folded, { value, row });
			if (found.size === max) break;
		}
	}
	return [...found.values()];
}

/** What the last rows of that name say about it; never a price, a rating, a date or a comment. */
export function described(
	fields: FieldDef[],
	newest: Rec[],
	title: FieldDef,
	name: string,
	skip: ReadonlySet<string> = new Set()
): Record<string, Value> {
	const wanted = fold(name);
	const same = newest.filter((row) => fold(String(row.data[title.id] ?? '')) === wanted);
	const out: Record<string, Value> = {};
	for (const field of fields) {
		if (field.id === title.id || skip.has(field.id) || !DESCRIPTIVE.has(field.type)) continue;
		const value = same.find((row) => !blank(row.data[field.id]))?.data[field.id];
		if (value !== undefined) out[field.id] = value;
	}
	return out;
}

/** The row the placeholders show: the last one with these keys and, where rows are named, this name. */
export function lastLike(
	newest: Rec[],
	done: (row: Rec) => boolean,
	keys: { field: FieldDef; value: Value }[],
	title?: { field: FieldDef; value: Value }
): Rec | undefined {
	const name = title === undefined ? '' : fold(String(title.value ?? ''));
	if (title !== undefined && name === '') return undefined;
	return newest.find(
		(row) =>
			done(row) &&
			keys.every(
				({ field, value }) => blank(value) || sameValue(row.data[field.id], value ?? null)
			) &&
			(title === undefined || fold(String(row.data[title.field.id] ?? '')) === name)
	);
}

/** The numbers most rows fill: what a set, a weighing or a meal measures. */
export function measures(fields: FieldDef[], rows: Rec[], counter?: FieldDef): FieldDef[] {
	return fields.filter(
		(field) =>
			(field.type === 'number' || field.type === 'currency' || field.type === 'duration') &&
			field.id !== counter?.id &&
			usualIn(field, rows)
	);
}

/** Whether a row was done, judged on what the form's `fields` measure: a planned or skipped one leaves that blank. */
export function doneBy(fields: FieldDef[], rows: Rec[], counter?: FieldDef): (row: Rec) => boolean {
	const measured = measures(fields, rows, counter);
	if (measured.length === 0) return doneRows(fields, rows);
	return (row) => measured.every((field) => !blank(row.data[field.id]));
}

/** A field's values, the most used first; among equals, the one seen first in `newest`. */
export function mostUsed(newest: Rec[], field: FieldDef): string[] {
	const count = new Map<string, number>();
	for (const row of newest) {
		for (const value of [row.data[field.id]].flat()) {
			if (typeof value === 'string' && value !== '') count.set(value, (count.get(value) ?? 0) + 1);
		}
	}
	return [...count.keys()].toSorted((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
}

/** The fields that keep one value from set to set over the last sessions, as a grip does. */
export function steady(
	fields: FieldDef[],
	newest: Rec[],
	keys: FieldDef[],
	dayOf: (row: Rec) => string,
	sessions = 10
): Set<string> {
	const days = new Set<string>();
	const groups = new Map<string, Rec[]>();
	for (const row of newest) {
		const day = dayOf(row);
		days.add(day);
		if (days.size > sessions) break;
		const key = JSON.stringify([day, ...keys.map((field) => row.data[field.id] ?? null)]);
		const held = groups.get(key);
		if (held === undefined) groups.set(key, [row]);
		else held.push(row);
	}
	const several = [...groups.values()].filter((rows) => rows.length > 1);
	// Too few groups to tell what never changes.
	if (several.length < 3) return new Set();
	const varies = (field: FieldDef): number =>
		several.filter((rows) =>
			rows.some((row) => !sameValue(row.data[field.id], rows[0].data[field.id]))
		).length;
	return new Set(
		fields.filter((field) => varies(field) * 10 <= several.length).map((field) => field.id)
	);
}
