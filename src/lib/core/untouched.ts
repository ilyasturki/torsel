import { DELETED } from './model.ts';
import type { Change, Rec, Value } from './model.ts';

/** A change that puts back what a step replaced; `wrote` is what that step put there. */
export type Step = Change & { wrote?: Record<string, Value> };

const same = (a: Value | undefined, b: Value | undefined): boolean =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What of `set` may still be put back: a cell changed since the step, from elsewhere, stays. */
export function untouched(rec: Rec | undefined, { set, wrote }: Step): Record<string, Value> {
	// A step kept before steps said what they wrote.
	if (wrote === undefined || rec === undefined) return set;
	const ours = (key: string): boolean => same(rec.data[key], wrote[key]);
	// Taking a new record back takes all of it: not one written to since.
	if (set[DELETED] === true && wrote[DELETED] !== true) {
		const all = Object.keys({ ...rec.data, ...wrote });
		return rec.data[DELETED] === true || all.every(ours) ? set : {};
	}
	return Object.fromEntries(
		Object.entries(set).filter(([key, to]) => ours(key) || same(rec.data[key], to))
	);
}
