import { z } from 'zod';

import { IMAGE_TYPES, imagesOf } from '../../core/images.ts';
import type { FieldDef, Rec, Value } from '../../core/model.ts';
import type { SqlValue } from '../../core/sql.ts';
import { computeRecords } from '../../core/sql.ts';
import type { Workspace } from '../../core/workspace.ts';
import { createdAt } from '../../core/workspace.ts';
import { serially } from '../db/serial.ts';
import { SqlRefusal, sqlPool } from '../sql/pool.ts';

export const IMAGE = z
	.strictObject({
		id: z.string().describe("the image's sha-256; write it back to keep the image"),
		type: z.enum(IMAGE_TYPES),
		w: z.number().int().describe('width in pixels'),
		h: z.number().int().describe('height in pixels'),
		size: z.number().int().describe('bytes'),
		name: z.string().optional().describe('the file name it was added with'),
		src: z.string().optional().describe('the link it was fetched from')
	})
	.meta({ id: 'Image' });

export const CELL_OUT = z
	.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string()), z.array(IMAGE)])
	.describe(
		'as written: text; a number (an amount, percent points, a score for a rating, seconds for a duration); a YYYY-MM-DD date or YYYY-MM-DDTHH:MM datetime; a boolean for a check; the choice text; an array of choice texts; the id of the linked row; an array of Image for an image field; a formula as SQLite computes it; null when empty'
	);

export const ROW = z
	.strictObject({
		id: z.string(),
		createdAt: z.string().describe('ISO 8601'),
		fields: z.record(z.string(), CELL_OUT).describe('every field of the table, by name (or id)'),
		uncomputed: z
			.array(z.string())
			.optional()
			.describe(
				'the formula fields, keyed as in fields, whose value could not be worked out this time (too slow, or refused): their null is not an empty cell; only on rows that have some'
			)
	})
	.meta({ id: 'Row' });

export type Row = z.infer<typeof ROW>;

export type Keys = 'name' | 'id';

function cell(field: FieldDef, value: Value | undefined): Row['fields'][string] {
	if (value === undefined || value === null) {
		return null;
	}
	if (field.type === 'image') {
		const refs = imagesOf(value);
		return refs.length === 0 ? null : refs;
	}
	if (Array.isArray(value)) {
		return value.filter((item) => typeof item === 'string');
	}
	return typeof value === 'object' ? null : value;
}

type Computed = {
	/** By row id, then field id. */
	values: Map<string, Map<string, SqlValue>>;
	/** The fields that could not be worked out. */
	failed: Set<string>;
};

export async function formulas(
	ws: Workspace,
	table: string,
	fields: FieldDef[],
	rows: Rec[],
	sqlTurn: string
): Promise<Computed> {
	const computed = fields.filter((field) => field.type === 'formula');
	const values = new Map<string, Map<string, SqlValue>>();
	const space = ws.table(table)?.space;
	if (computed.length === 0 || rows.length === 0 || space === undefined) {
		return { values, failed: new Set() };
	}
	const ids = computed.map((field) => field.id);
	try {
		const { cells, failed } = await serially(sqlTurn, () =>
			sqlPool.run(computeRecords(ws, space, [table]), space, {
				kind: 'formula-cells',
				table,
				fields: ids,
				rows: rows.map((row) => row.id)
			})
		);
		for (const [row, found] of cells) {
			values.set(row, new Map(ids.map((id, index) => [id, found[index]])));
		}
		return { values, failed: new Set(failed) };
	} catch (error) {
		if (!(error instanceof SqlRefusal)) throw error;
		return { values, failed: new Set(ids) };
	}
}

export async function shapeRows(
	ws: Workspace,
	table: string,
	rows: Rec[],
	sqlTurn: string,
	picked: FieldDef[] = ws.fields(table),
	keys: Keys = 'name'
): Promise<Row[]> {
	const { values, failed } = await formulas(ws, table, picked, rows, sqlTurn);
	const keyOf = (field: FieldDef): string => (keys === 'id' ? field.id : field.name);
	const uncomputed = picked.filter((field) => failed.has(field.id)).map(keyOf);
	return rows.map((row) => {
		const fields: Row['fields'] = {};
		for (const field of picked) {
			fields[keyOf(field)] =
				field.type === 'formula'
					? (values.get(row.id)?.get(field.id) ?? null)
					: cell(field, row.data[field.id]);
		}
		return {
			id: row.id,
			createdAt: new Date(createdAt(row)).toISOString(),
			fields,
			...(uncomputed.length > 0 && { uncomputed })
		};
	});
}

type Position = { at: number; id: string };

export function rowCursor(row: Rec): string {
	return Buffer.from(JSON.stringify([createdAt(row), row.id])).toString('base64url');
}

/** Where a page cursor points, or null when it is not one this API gave. */
export function readRowCursor(cursor: string): Position | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
	} catch {
		return null;
	}
	return Array.isArray(parsed) &&
		parsed.length === 2 &&
		typeof parsed[0] === 'number' &&
		typeof parsed[1] === 'string'
		? { at: parsed[0], id: parsed[1] }
		: null;
}

/** The rows after `position`, in the order `Workspace.rows` keeps: creation time, then id. */
export function after(rows: Rec[], position: Position | null): Rec[] {
	if (position === null) {
		return rows;
	}
	return rows.filter((row) => {
		const at = createdAt(row);
		return at > position.at || (at === position.at && row.id.localeCompare(position.id) > 0);
	});
}
