import type { FieldDef, FieldType, Rec, Value } from '#lib/core/model.ts';
import { isDated } from '#lib/core/model.ts';
import { isAddress } from '#lib/core/values.ts';

import { cellValue, type Computed } from './grid.ts';

/** What one row of a phone's list says: its name, a few values, a picture. */
export type RowLook = { title: FieldDef | undefined; values: FieldDef[]; pictures: FieldDef[] };

const SAMPLE = 200;
const VALUES = 3;
const MEASURES = 2;
const MEASURED = new Set<FieldType>(['number', 'currency', 'percent', 'duration', 'rating']);
// Read in full in the row's sheet, never in a line of the list.
const NEVER = new Set<FieldType>(['image', 'longtext', 'url', 'email', 'phone']);

const blank = (value: Value | undefined): boolean =>
	value === null || value === undefined || value === '' || value === false;

export function rowLook(fields: FieldDef[], rows: Rec[], computed: Computed): RowLook {
	const sample = rows.slice(-SAMPLE);
	const written = new Map(
		fields.map((field) => [
			field.id,
			sample.map((row) => cellValue(row, field, computed)).filter((value) => !blank(value))
		])
	);
	const values = (field: FieldDef): Value[] => written.get(field.id) as Value[];
	const often = (field: FieldDef, share: number): boolean =>
		values(field).length >= sample.length * share;
	const distinct = (field: FieldDef): number => new Set(values(field).map(String)).size;

	const named = fields.filter((field) => field.type === 'choice' || field.type === 'link');
	const title =
		fields.find((field) => field.type === 'text' && often(field, 0.5)) ??
		named.filter((field) => often(field, 0.5)).sort((a, b) => distinct(b) - distinct(a))[0] ??
		fields.find((field) => isDated(field.type)) ??
		fields.find((field) => !NEVER.has(field.type));

	const candidates = fields.filter(
		(field) =>
			field !== title &&
			!NEVER.has(field.type) &&
			(sample.length === 0 || (values(field).length > 0 && often(field, 0.3))) &&
			!values(field).some((value) => isAddress(value))
	);
	const dated = candidates.filter((field) => isDated(field.type)).slice(0, 1);
	const measures = candidates
		.filter(
			(field) =>
				MEASURED.has(field.type) ||
				(field.type === 'formula' && typeof values(field)[0] === 'number')
		)
		// What was typed before what is worked out, then what varies: a weight before a set's number.
		.sort(
			(a, b) =>
				Number(a.type === 'formula') - Number(b.type === 'formula') || distinct(b) - distinct(a)
		)
		.slice(0, MEASURES);
	const others = candidates.filter((field) => !dated.includes(field) && !measures.includes(field));
	const picked = new Set([...dated, ...measures, ...others].slice(0, VALUES));

	return {
		title,
		values: fields.filter((field) => picked.has(field)),
		pictures: fields.filter((field) => field.type === 'image')
	};
}

/** A table is read newest first: by its first date, else by when a row was added. */
export function newestFirst(rows: Rec[], fields: FieldDef[], computed: Computed): Rec[] {
	const dated = fields.find((field) => isDated(field.type));
	const out = rows.toReversed();
	if (dated === undefined) return out;
	const at = new Map(out.map((row) => [row.id, String(cellValue(row, dated, computed) ?? '')]));
	return out.sort((a, b) => (at.get(b.id) as string).localeCompare(at.get(a.id) as string));
}
