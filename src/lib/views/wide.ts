import { tokenIds } from '#lib/core/formula.ts';
import type { FieldDef, FieldType, Rec, Value } from '#lib/core/model.ts';
import { isDated, isNumeric } from '#lib/core/model.ts';

export type Read = (row: Rec, field: FieldDef) => Value | undefined;

/** Columns said through one of them, `lead`; `pair` are the two factors whose product the lead is. */
export type Fold = {
	kind: 'date' | 'key' | 'sum';
	lead: string;
	members: string[];
	pair?: [string, string];
};

export type WideLayout = {
	/** One same value on every row. */
	same: string[];
	/** Nothing on any row. */
	empty: string[];
	folds: Fold[];
	/** Enough rows a date for each to get its own line. */
	dated: boolean;
	/** The rows as they come already follow that date. */
	ordered: boolean;
};

/** What one person chose to see of one table. */
export type WideChoice = {
	plain: boolean;
	/** The leads whose fold is spread out as columns. */
	open: string[];
	/** Columns said above the table, and wanted in it all the same. */
	kept: string[];
};

export type Column = {
	field: FieldDef;
	/** What this column stands for besides itself. */
	fold?: Fold;
};

const SAID_ONCE = 5;
const FOLDED = 30;
const FILLED = 0.9;
const VALUES = 3;
const REPEATS = 3;
const REPEATS_FOR_FIGURES = 10;
const ROWS_A_DATE = 5;

const NEVER_SAID: ReadonlySet<FieldType> = new Set(['longtext', 'image', 'formula', 'check']);
const KEYS: ReadonlySet<FieldType> = new Set(['text', 'choice', 'link']);
const FOLLOWERS: ReadonlySet<FieldType> = new Set([
	'text',
	'choice',
	'choices',
	'link',
	'url',
	'email',
	'phone'
]);
const FIGURES: ReadonlySet<FieldType> = new Set([
	'number',
	'currency',
	'percent',
	'rating',
	'duration'
]);

const PRODUCT = /^\s*\{\{([a-z]_[0-9a-z]+)\}\}\s*\*\s*\{\{([a-z]_[0-9a-z]+)\}\}\s*$/u;

export const noLayout: WideLayout = {
	same: [],
	empty: [],
	folds: [],
	dated: false,
	ordered: false
};

export const noChoice: WideChoice = { plain: false, open: [], kept: [] };

/** An unticked box is an answer still to give: only a missing value is empty. */
export const blank = (value: Value | undefined): boolean =>
	value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);

function token(value: Value | undefined): Value {
	if (blank(value)) return null;
	return Array.isArray(value) ? JSON.stringify(value) : (value as Value);
}

type Cells = (field: FieldDef) => Value[];

function columnReader(rows: readonly Rec[], read: Read): Cells {
	const known = new Map<string, Value[]>();
	return (field) => {
		let cells = known.get(field.id);
		if (cells === undefined) {
			cells = rows.map((row) => token(read(row, field)));
			known.set(field.id, cells);
		}
		return cells;
	};
}

const allEmpty = (cells: Value[]): boolean => cells.every((value) => value === null);

const allSame = (cells: Value[]): boolean =>
	cells[0] !== null && cells.every((value) => value === cells[0]);

function decides(key: Value[], cells: Value[]): boolean {
	const said = new Map<Value, Value>();
	return key.every((value, at) => {
		// A row with no key has an empty cell: what follows it would show nowhere.
		if (value === null && cells[at] !== null) return false;
		const known = said.get(value);
		if (known === undefined) {
			said.set(value, cells[at]);
			return true;
		}
		return known === cells[at];
	});
}

function repeats(cells: Value[]): number {
	const filled = cells.filter((value) => value !== null);
	const values = new Set(filled).size;
	if (filled.length < cells.length * FILLED || values < VALUES) return 0;
	const mean = filled.length / values;
	return mean >= REPEATS ? mean : 0;
}

/** Rows with no date fit anywhere: a row just added has none yet. */
export function inDateOrder(cells: readonly (Value | undefined)[]): boolean {
	const dates = cells.filter((value) => !blank(value)).map(String);
	return (
		dates.every((date, at) => at === 0 || date >= dates[at - 1]) ||
		dates.every((date, at) => at === 0 || date <= dates[at - 1])
	);
}

const rowsADate = (cells: Value[]): number => cells.length / new Set(cells).size;

function sums(
	fields: FieldDef[],
	used: ReadonlySet<string>
): { folds: Fold[]; inputs: Set<string> } {
	const byId = new Map(fields.map((field) => [field.id, field]));
	const inputs = new Set<string>();
	const parts: Set<string>[] = [];
	for (const field of fields) {
		if (field.type !== 'formula') continue;
		const own = tokenIds(field.expr ?? '').filter((id) => byId.has(id) && id !== field.id);
		for (const id of own) inputs.add(id);
		const part = new Set([field.id, ...own]);
		for (const other of parts.filter((known) => [...part].some((id) => known.has(id)))) {
			for (const id of other) part.add(id);
			parts.splice(parts.indexOf(other), 1);
		}
		parts.push(part);
	}
	const folds: Fold[] = [];
	for (const part of parts) {
		const members = fields.filter((field) => part.has(field.id) && !used.has(field.id));
		const formulas = members.filter((field) => field.type === 'formula');
		if (members.length < 2 || formulas.length === 0) continue;
		const ids = members.map((field) => field.id);
		const product = formulas
			.map((field) => ({ field, factors: PRODUCT.exec(field.expr ?? '')?.slice(1) ?? [] }))
			.find(({ factors: [a, b] }) => a !== b && ids.includes(a) && ids.includes(b));
		// Only a product can be read in one cell: any other formula would hide the figures it starts from.
		if (product === undefined) continue;
		folds.push({
			kind: 'sum',
			lead: product.field.id,
			members: ids,
			pair: ids.filter((id) => product.factors.includes(id)) as [string, string]
		});
	}
	return { folds, inputs };
}

/** A product's cell is empty where a factor is: whether a row then has a value shown nowhere. */
function productLoses(members: FieldDef[], pair: readonly string[], cells: Cells): boolean {
	const all = members.map(cells);
	const factors = members.filter((field) => pair.includes(field.id)).map(cells);
	return (factors[0] ?? []).some(
		(_, row) =>
			factors.some((factor) => factor[row] === null) && all.some((column) => column[row] !== null)
	);
}

/**
 * What a table says twice, read from all its rows whatever is searched, sorted or filtered.
 * `worked`: the formulas' values are known; until then none can be called empty.
 */
export function wideLayout(
	fields: FieldDef[],
	rows: readonly Rec[],
	read: Read,
	worked = true
): WideLayout {
	const count = rows.length;
	if (count < SAID_ONCE || fields.length === 0) return noLayout;
	const cells = columnReader(rows, read);
	const [first, ...others] = fields;
	const used = new Set([first.id]);
	const layout: WideLayout = { same: [], empty: [], folds: [], dated: false, ordered: false };

	for (const field of others) {
		if (field.type === 'formula' && !worked) continue;
		if (allEmpty(cells(field))) layout.empty.push(field.id);
		else if (!NEVER_SAID.has(field.type) && allSame(cells(field))) layout.same.push(field.id);
		else continue;
		used.add(field.id);
	}

	const { folds, inputs } = sums(fields, used);
	for (const fold of folds) {
		const members = fields.filter((field) => fold.members.includes(field.id));
		if (productLoses(members, fold.pair ?? [], cells)) continue;
		layout.folds.push(fold);
		for (const id of fold.members) used.add(id);
	}

	if (count >= FOLDED) {
		const keys = [
			...fields.filter((field) => isDated(field.type)),
			...fields.filter((field) => KEYS.has(field.type))
		];
		let dates = false;
		for (const key of keys) {
			const dated = isDated(key.type);
			if ((used.has(key.id) && key !== first) || (dated && dates)) continue;
			const mean = repeats(cells(key));
			if (mean === 0) continue;
			const figures = dated || mean >= REPEATS_FOR_FIGURES;
			const followers = fields.filter((field) => {
				if (field === key || used.has(field.id) || inputs.has(field.id)) return false;
				if (!FOLLOWERS.has(field.type) && !(figures && FIGURES.has(field.type))) return false;
				const values = cells(field);
				return (
					values.filter((value) => value !== null).length >= count / 2 &&
					!values.every((value) => value === values[0]) &&
					decides(cells(key), values)
				);
			});
			if (followers.length === 0) continue;
			for (const field of [key, ...followers]) used.add(field.id);
			layout.folds.push({
				kind: dated ? 'date' : 'key',
				lead: key.id,
				members: [key.id, ...followers.map((field) => field.id)]
			});
			if (dated) {
				dates = true;
				layout.dated = rowsADate(cells(key)) >= ROWS_A_DATE;
				layout.ordered = inDateOrder(cells(key));
			}
		}
	}
	return layout;
}

/** The same layout less what the rows no longer bear out: an edit brings columns back, never takes one away. */
export function narrowed(
	layout: WideLayout,
	fields: FieldDef[],
	rows: readonly Rec[],
	read: Read,
	worked = true
): WideLayout {
	const cells = columnReader(rows, read);
	const byId = new Map(fields.map((field) => [field.id, field]));
	const holds = (id: string, test: (values: Value[]) => boolean): boolean => {
		const field = byId.get(id);
		if (field === undefined) return false;
		return (field.type === 'formula' && !worked) || test(cells(field));
	};
	const folds = layout.folds.flatMap((fold): Fold[] => {
		const lead = byId.get(fold.lead);
		if (lead === undefined) return [];
		const members = fold.members.filter((id) => {
			const field = byId.get(id);
			if (field === undefined) return false;
			if (field === lead) return true;
			return fold.kind === 'sum' || decides(cells(lead), cells(field));
		});
		const factors = PRODUCT.exec(lead.expr ?? '')?.slice(1);
		if (fold.pair !== undefined) {
			if (!fold.pair.every((id) => factors?.includes(id))) return [];
			const held = members.flatMap((id) => byId.get(id) ?? []);
			if (productLoses(held, fold.pair, cells)) return [];
		}
		return members.length < 2 ? [] : [{ ...fold, members }];
	});
	const date = folds.find((fold) => fold.kind === 'date');
	const dates = date === undefined ? [] : cells(byId.get(date.lead) as FieldDef);
	const next = {
		same: layout.same.filter((id) => holds(id, allSame) && !NEVER_SAID.has(byId.get(id)!.type)),
		empty: layout.empty.filter((id) => holds(id, allEmpty)),
		folds,
		dated: layout.dated && dates.length > 0 && rowsADate(dates) >= ROWS_A_DATE,
		ordered: layout.ordered && dates.length > 0 && inDateOrder(dates)
	};
	return JSON.stringify(next) === JSON.stringify(layout) ? layout : next;
}

/** The columns on screen. `held`: those whose own cells carry a total or a colour scale. */
export function wideColumns(
	fields: FieldDef[],
	layout: WideLayout,
	choice: WideChoice,
	held: ReadonlySet<string>,
	/** The date said on lines of its own rather than in a column. */
	lined: Fold | undefined
): Column[] {
	if (choice.plain) return fields.map((field) => ({ field }));
	const said = new Set([...layout.same, ...layout.empty]);
	const byId = new Map(fields.map((field) => [field.id, field]));
	const done = new Set<Fold>();
	return fields.flatMap((field, at): Column[] => {
		const alone = held.has(field.id);
		if (said.has(field.id)) return alone || choice.kept.includes(field.id) ? [{ field }] : [];
		const fold = layout.folds.find((known) => known.members.includes(field.id));
		if (fold === undefined || (alone && field.id !== fold.lead)) return [{ field }];
		if (done.has(fold) || (fold === lined && !alone)) return [];
		done.add(fold);
		const members = fold.members.flatMap((id) => byId.get(id) ?? []);
		if (choice.open.includes(fold.lead)) {
			const spread = members.filter((member) => member.id === field.id || !held.has(member.id));
			return spread
				.toSorted((a, b) => fields.indexOf(a) - fields.indexOf(b))
				.map((member) => ({ field: member }));
		}
		const lead = byId.get(fold.lead);
		// The table's first column names its rows: it is never taken over by another.
		if (lead === undefined || (at === 0 && lead !== field)) {
			done.delete(fold);
			return [{ field }];
		}
		return [{ field: lead, fold }];
	});
}

/** The date said on lines across the table, if this order of the rows lets it. */
export function dateLines(
	layout: WideLayout,
	choice: WideChoice,
	sorts: readonly { field: string }[],
	held: ReadonlySet<string>
): Fold | undefined {
	if (choice.plain || !layout.dated) return undefined;
	const fold = layout.folds.find((known) => known.kind === 'date');
	if (fold === undefined || choice.open.includes(fold.lead)) return undefined;
	if (held.has(fold.lead)) return undefined;
	return (sorts.length === 0 ? layout.ordered : sorts[0].field === fold.lead) ? fold : undefined;
}

/** Where a line starts: each time the date changes from one row to the next. */
export function dateRuns(rows: readonly Rec[], date: FieldDef, read: Read): number[] {
	const starts: number[] = [];
	let last: Value | undefined;
	rows.forEach((row, at) => {
		const value = token(read(row, date));
		if (at === 0 || value !== last) starts.push(at);
		last = value;
	});
	return starts;
}

const BLOCK = 8;

/** A row's fields in the groups they fold into; those on their own go by eight. */
export function blocksOf(fields: readonly FieldDef[], layout: WideLayout): FieldDef[][] {
	const blocks: FieldDef[][] = [];
	const placed = new Set<string>();
	let loose: FieldDef[] | null = null;
	for (const field of fields) {
		if (placed.has(field.id)) continue;
		const fold = layout.folds.find((item) => item.members.includes(field.id));
		if (fold !== undefined) {
			const block = fields.filter((other) => fold.members.includes(other.id));
			for (const other of block) placed.add(other.id);
			blocks.push(block);
			loose = null;
			continue;
		}
		if (loose === null || loose.length === BLOCK) {
			loose = [];
			blocks.push(loose);
		}
		loose.push(field);
	}
	return blocks;
}

export type Compared = {
	lines: FieldDef[];
	/** What tells the rows apart, said first and row by row. */
	lead: FieldDef | undefined;
	/** The title every row shares, said once as their name. */
	head: FieldDef | undefined;
};

export function alikeIn(rows: readonly Rec[], field: FieldDef, read: Read): boolean {
	return new Set(rows.map((row) => token(read(row, field)))).size === 1;
}

export function compared(
	fields: readonly FieldDef[],
	title: FieldDef | undefined,
	rows: readonly Rec[],
	read: Read
): Compared {
	const same = new Set(fields.filter((field) => alikeIn(rows, field, read)));
	const head = title !== undefined && same.has(title) ? title : undefined;
	const others = fields.filter((field) => field !== head);
	const differing = others.filter((field) => !same.has(field));
	const telling = differing.filter((field) => field.type !== 'image');
	const lead =
		(head === undefined ? title : undefined) ??
		telling.find((field) => isDated(field.type)) ??
		telling.find((field) => isNumeric(field.type)) ??
		telling[0] ??
		others.find((field) => isDated(field.type)) ??
		others[0];
	const lines = [...differing, ...others.filter((field) => same.has(field))];
	return {
		lines: lead === undefined ? lines : [lead, ...lines.filter((field) => field !== lead)],
		lead,
		head
	};
}
