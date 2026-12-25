import { z } from 'zod';

import { imagesOf } from '../../core/images.ts';
import type { Change, FieldDef, Rec, Value } from '../../core/model.ts';
import { DELETED } from '../../core/model.ts';
import type { SqlValue } from '../../core/sql.ts';
import type { Workspace } from '../../core/workspace.ts';
import { formulas } from '../api/rows.ts';

const MAX_ROWS = 200;
const MAX_BYTES = 48_000;

const CELL = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.array(z.string()),
	z.array(z.strictObject({ id: z.string(), name: z.string().optional() }))
]);

/** What every write adds to its result for a client outside the app. */
export const WRITTEN = {
	url: z
		.string()
		.optional()
		.describe('opens the table or view written to in the app: give it to the person'),
	written: z
		.array(z.record(z.string(), CELL))
		.optional()
		.describe(
			'the rows as stored, by field name with "_id": formulas computed, a link as the text of the linked row, empty cells left out'
		),
	omitted: z.number().optional().describe('rows written but not repeated here'),
	uncomputed: z
		.array(z.string())
		.optional()
		.describe(
			'formula fields that could not be worked out this time (too slow, or refused): their absence is not an empty cell'
		)
};

export type Link = (table: string, view?: string) => string;

type Written = {
	url?: string;
	written?: Record<string, z.infer<typeof CELL>>[];
	omitted?: number;
	uncomputed?: string[];
};

function cell(
	ws: Workspace,
	field: FieldDef,
	value: Value | SqlValue | undefined
): z.infer<typeof CELL> | undefined {
	if (value === undefined || value === null || value === '') return undefined;
	if (field.type === 'image') {
		const refs = imagesOf(value as Value).map(({ id, name }) =>
			name === undefined ? { id } : { id, name }
		);
		return refs.length === 0 ? undefined : refs;
	}
	if (field.type === 'link' && typeof value === 'string') return ws.rowTitle(value);
	if (Array.isArray(value)) return value.filter((item) => typeof item === 'string');
	return typeof value === 'object' ? undefined : value;
}

async function echoed(ws: Workspace, tableId: string, rows: Rec[], turn: string): Promise<Written> {
	const fields = ws.fields(tableId);
	const shown = rows.slice(0, MAX_ROWS);
	const { values: computed, failed } = await formulas(ws, tableId, fields, shown, turn);
	const uncomputed = fields.filter((field) => failed.has(field.id)).map((field) => field.name);
	const out: NonNullable<Written['written']> = [];
	let bytes = 0;
	for (const row of shown) {
		const values: NonNullable<Written['written']>[number] = { _id: row.id };
		for (const field of fields) {
			const value = cell(
				ws,
				field,
				field.type === 'formula' ? computed.get(row.id)?.get(field.id) : row.data[field.id]
			);
			if (value !== undefined) values[field.name] = value;
		}
		bytes += JSON.stringify(values).length;
		if (bytes > MAX_BYTES && out.length > 0) break;
		out.push(values);
	}
	return {
		written: out,
		...(out.length < rows.length ? { omitted: rows.length - out.length } : {}),
		...(uncomputed.length > 0 && { uncomputed })
	};
}

/** The link and rows of a write, read back from the records its changes named. */
export async function written(
	ws: Workspace,
	changes: Change[],
	link: Link,
	turn: string
): Promise<Written> {
	const records = [...new Set(changes.map((change) => change.id))].flatMap((id) => {
		const rec = ws.get(id);
		return rec === undefined ? [] : [rec];
	});
	const table =
		records.find((rec) => rec.kind === 'table')?.id ??
		records.find((rec) => rec.kind !== 'base')?.parent;
	if (table === undefined || ws.table(table) === undefined) return {};

	// A new table comes with its views: the link is the table's, not one of them.
	const view = records.some((rec) => rec.kind === 'table')
		? undefined
		: records.find((rec) => rec.kind === 'view' && rec.data[DELETED] !== true)?.id;
	const rows = records.filter(
		(rec) => rec.kind === 'row' && rec.parent === table && ws.live(rec.id) !== undefined
	);
	return {
		url: link(table, view),
		...(rows.length === 0 ? {} : await echoed(ws, table, rows, turn))
	};
}
