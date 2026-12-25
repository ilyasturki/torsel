import { OPS, TOTALS, arity } from './conditions.ts';
import { imagesOf } from './images.ts';
import { NO_LOOKUP, isConnector, lookupOf } from './lookup.ts';
import type { FieldType, Value, ViewConfig } from './model.ts';
import { FIELD_TYPES, FORMAT_KEYS, isDated, isNumeric } from './model.ts';
import type { Role } from './shared.ts';
import { cellLength, isDay } from './values.ts';

type Test = (value: Value) => boolean;

const isText = (value: Value): value is string => typeof value === 'string';
const isNumber: Test = (value) => typeof value === 'number' && Number.isFinite(value);
const isScalar: Test = (value) => typeof value !== 'object' || value === null;
const isOneOf =
	(list: readonly Value[]): Test =>
	(value) =>
		list.includes(value);

const isMap = (value: Value | undefined): value is Record<string, Value> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a field of this type holds such a value: any other breaks the screens that read it. */
export function fitsCell(type: Value | undefined, value: Value): boolean {
	if (!(FIELD_TYPES as readonly unknown[]).includes(type)) return false;
	if (type === 'link' || type === 'formula') return false;
	if (value === null) return true;
	const held = type as FieldType;
	if (isNumeric(held)) return isNumber(value);
	if (isDated(held)) return isDay(value);
	if (held === 'check') return typeof value === 'boolean';
	if (held === 'choices') return Array.isArray(value) && value.every(isText);
	if (held === 'image') return Array.isArray(value) && imagesOf(value).length === value.length;
	return isText(value);
}

const MAX_RULES = 100;

const list =
	(test: Test, max = Infinity) =>
	(value: Value): Value | undefined =>
		Array.isArray(value) ? value.filter(test).slice(0, max) : undefined;

const maybe =
	(test: Test) =>
	(value: Value): Value | undefined =>
		value === null || test(value) ? value : undefined;

const byField =
	(test: Test) =>
	(value: Value): Value | undefined =>
		isMap(value)
			? Object.fromEntries(Object.entries(value).filter(([, each]) => test(each)))
			: undefined;

const isCondition: Test = (value) => {
	if (!isMap(value) || !isOneOf(OPS)(value.op)) return false;
	const { field = null, op, value: wanted = null } = value;
	if (field !== null && !isText(field)) return false;
	return arity(op as (typeof OPS)[number]) === 'list' || arity(op as (typeof OPS)[number]) === 'two'
		? isScalar(wanted) || (Array.isArray(wanted) && wanted.every(isScalar))
		: isScalar(wanted);
};

const isRule: Test = (value) => {
	if (!isMap(value)) return false;
	if ('when' in value) return isCondition(value.when) && isText(value.color);
	return 'scale' in value ? isText(value.scale) && isText(value.color) : isText(value.choices);
};

const isSort: Test = (value) =>
	isMap(value) && isText(value.field) && isOneOf(['asc', 'desc'])(value.dir);

const BUCKETS = ['day', 'week', 'month'];
const AGGREGATES = ['count', 'sum', 'avg', 'max', 'min'];
const isToggle: Test = (value) => typeof value === 'boolean';

const isGoalBy: Test = (value) =>
	isMap(value) &&
	[value.x, value.y].every((id) => id === null || isText(id)) &&
	(value.bucket === null || isOneOf(BUCKETS)(value.bucket)) &&
	isOneOf(AGGREGATES)(value.agg);

const isPair =
	(first: string, second: string): Test =>
	(value) =>
		isMap(value) && isText(value[first]) && isText(value[second]);

const isSource: Test = (value) =>
	isMap(value) &&
	[value.field, value.table, value.name].every((id) => id !== undefined && isText(id)) &&
	(value.where === undefined || isPair('field', 'equals')(value.where)) &&
	(value.count === undefined || isText(value.count)) &&
	(value.starts === undefined ||
		(Array.isArray(value.starts) && value.starts.every(isPair('field', 'from'))));

const CONFIG: Record<keyof ViewConfig, (value: Value) => Value | undefined> = {
	filters: list(isCondition, MAX_RULES),
	hidden: list(isText),
	sort: (value) => (value === null ? null : list(isSort, MAX_RULES)(value)),
	widths: byField(isNumber),
	tall: maybe(isToggle),
	colors: list(isRule, MAX_RULES),
	totals: byField(isOneOf(TOTALS)),
	group: maybe(isText),
	fields: list(isText),
	match: list(isText),
	daily: list(isText),
	source: (value) => (isSource(value) ? value : undefined),
	keep: maybe(isToggle),
	title: maybe(isText),
	show: list(isText),
	cover: maybe(isText),
	kind: maybe(isOneOf(['bar', 'line'])),
	x: maybe(isText),
	bucket: maybe(isOneOf(BUCKETS)),
	agg: maybe(isOneOf(AGGREGATES)),
	y: maybe(isText),
	color: maybe(isText),
	rolling: maybe(isNumber),
	goal: maybe(isNumber),
	goalBy: maybe(isGoalBy)
};

/** A view's settings as the app writes them: what another account stored in their place is left out. */
export function shownConfig(value: Value | undefined): Record<string, Value> {
	if (!isMap(value)) return {};
	return Object.fromEntries(
		Object.entries(CONFIG).flatMap(([key, read]) => {
			const held = value[key] === undefined ? undefined : read(value[key]);
			return held === undefined ? [] : [[key, held]];
		})
	);
}

const PLAIN = ['name', 'type', 'order', 'description', ...FORMAT_KEYS] as const;

/** What a guest needs of a field to read it and fill it; neither who else fills it nor from where. */
export function shownField(data: Record<string, Value>, role: Role): Record<string, Value> {
	const out: Record<string, Value> = {};
	for (const key of PLAIN) {
		const value = data[key];
		if (value !== undefined && isScalar(value)) out[key] = value;
	}
	// Any other shape makes every amount throw as it is formatted.
	if (isText(out.currency ?? null) && !/^[A-Z]{3}$/u.test(out.currency as string)) {
		out.currency = null;
	}
	if (Array.isArray(data.choices)) {
		out.choices = data.choices.flatMap((choice) => {
			if (!isMap(choice) || !isText(choice.name)) return [];
			const { name, color = null, at } = choice;
			return [{ name, color: isText(color) ? color : null, ...(isNumber(at) && { at }) }];
		});
	}
	if (data.type === 'formula' && isText(data.expr ?? null)) out.expr = data.expr;
	const own = role === 'editor' && data.type === 'text' ? lookupOf(data.lookup) : null;
	// A connected service spends its owner's key: nobody else searches it.
	const lookup = own === null || isConnector(own.provider) ? null : own;
	if (lookup !== null) out.lookup = { provider: lookup.provider, near: null, map: lookup.map };
	else if (data.type === 'text' && data.lookup) out.lookup = NO_LOOKUP;
	return out;
}

/** The characters a guest's value may not add to: what the cell already held stays writable. */
export const outgrows = (value: Value, before: Value | undefined, max: number): boolean =>
	cellLength(value) > Math.max(max, cellLength(before));
