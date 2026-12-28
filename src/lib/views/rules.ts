import { formatValue } from '#lib/client/format.ts';
import type { Condition, FormulaHits } from '#lib/core/conditions.ts';
import { RELATIVE_DAYS, isRelativeDay, kindOf, pastOf } from '#lib/core/conditions.ts';
import type { Phrase } from '#lib/core/diff.ts';
import { namesIn, toDisplay } from '#lib/core/formula.ts';
import type { FieldDef, Value } from '#lib/core/model.ts';
import { isDated } from '#lib/core/model.ts';
import type { Workspace } from '#lib/core/workspace.ts';
import { rules as words } from '#lib/i18n/rules.ts';

import { cellValue } from './grid.ts';

/** Past this many, a column's values are typed rather than picked. */
export const MANY_VALUES = 60;

export function cellValues(
	ws: Workspace,
	field: FieldDef,
	computed: Parameters<typeof cellValue>[2]
): (string | number)[] {
	const found = new Set<string | number>();
	for (const row of ws.rows(field.table)) {
		const value: Value | undefined = cellValue(row, field, computed);
		if ((typeof value === 'string' && value !== '') || typeof value === 'number') found.add(value);
	}
	return [...found].sort((a, b) =>
		typeof a === 'number' && typeof b === 'number'
			? a - b
			: String(a).localeCompare(String(b), undefined, { numeric: true })
	);
}

/** The condition a filter line starts as on a column. */
export function startingCondition(
	ws: Workspace,
	field: FieldDef,
	computed: Parameters<typeof cellValue>[2]
): Condition {
	const kind = kindOf(field);
	const on = field.id;
	if (kind === 'choice' || kind === 'choices' || kind === 'link')
		return { field: on, op: 'any-of' };
	if (kind === 'check') return { field: on, op: 'checked' };
	if (kind === 'image') return { field: on, op: 'filled' };
	if (kind === 'text' && cellValues(ws, field, computed).length > MANY_VALUES) {
		return { field: on, op: 'contains' };
	}
	return { field: on, op: 'is' };
}

/** The column the first filter line is ready on. */
export function readyField(
	ws: Workspace,
	tableId: string,
	computed: Parameters<typeof cellValue>[2],
	last: string | undefined
): FieldDef | undefined {
	const fields = ws.fields(tableId);
	const few = (field: FieldDef) => {
		const count = cellValues(ws, field, computed).length;
		return count > 1 && count <= 10 && count < ws.rows(tableId).length;
	};
	return (
		fields.find((field) => field.id === last) ??
		fields.find((field) => kindOf(field) === 'choice' || kindOf(field) === 'choices') ??
		fields.find((field) => kindOf(field) === 'text' && few(field)) ??
		fields.find((field) => kindOf(field) === 'date') ??
		fields[0]
	);
}

function dayText(value: string): string {
	const past = pastOf(value);
	if (past !== null) return words.past[past.unit](past.count);
	return (RELATIVE_DAYS as readonly string[]).includes(value)
		? words.days[value as (typeof RELATIVE_DAYS)[number]]
		: value;
}

export function phraseText(phrase: Phrase): string {
	if (phrase.op === 'formula') return phrase.value[0] ?? '';
	const typed = ['contains', 'not-contains', 'starts', 'ends'].includes(phrase.op);
	const values = phrase.value.map((value) => (typed ? words.quoted(value) : dayText(value)));
	const value =
		phrase.op === 'between' || phrase.op === 'not-between'
			? words.either(values[0] ?? '', values[1] ?? '')
			: values.join(', ');
	return words.condition(phrase.field, words.ops[phrase.op], value);
}

function valueText(ws: Workspace, field: FieldDef | undefined, value: unknown): string {
	if (typeof value !== 'string' && typeof value !== 'number') return String(value);
	if (field === undefined) return String(value);
	if (field.type === 'link') return ws.rowTitle(String(value));
	if (isDated(field.type) || (field.type === 'formula' && field.result === 'date')) {
		return isRelativeDay(value) ? String(value) : formatValue({ type: 'date' }, String(value));
	}
	return typeof value === 'number' ? formatValue(field, value) : value;
}

export function phraseOf(ws: Workspace, tableId: string, condition: Condition): Phrase {
	if (condition.op === 'formula') {
		const base = ws.table(tableId)?.space ?? '';
		return {
			field: '',
			op: 'formula',
			value: [toDisplay(String(condition.value ?? ''), namesIn(ws, base))]
		};
	}
	const field = condition.field === null ? undefined : ws.field(condition.field);
	const values =
		condition.value === undefined
			? []
			: Array.isArray(condition.value)
				? condition.value
				: [condition.value];
	return {
		field: field?.name ?? '',
		op: condition.op,
		value: values.map((value) => valueText(ws, field, value))
	};
}

export function conditionText(ws: Workspace, tableId: string, condition: Condition): string {
	return phraseText(phraseOf(ws, tableId, condition));
}

/** A custom formula's value per row, worked out once per stored formula. */
export function formulaHits(read: (stored: string) => Map<string, unknown>): FormulaHits {
	const known = new Map<string, Map<string, unknown>>();
	return (stored) => {
		let values = known.get(stored);
		if (values === undefined) {
			values = read(stored);
			known.set(stored, values);
		}
		return values;
	};
}
