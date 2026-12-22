import { PATH, SOURCE } from './access.ts';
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
		// A source's own runs rewrite its table's mark and its fields' choices.
		const all = Object.keys({ ...rec.data, ...wrote }).filter(
			(key) => key !== SOURCE && !(key === 'choices' && rec.data[PATH] != null)
		);
		return rec.data[DELETED] === true || all.every(ours) ? set : {};
	}
	return Object.fromEntries(
		Object.entries(set).filter(([key, to]) => ours(key) || same(rec.data[key], to))
	);
}

/** What a take-back leaves in place: a record made by the step and written to since, what holds it, and all made inside those. */
export function staying(get: (id: string) => Rec | undefined, steps: Step[]): Set<string> {
	const oldestFirst = steps.toReversed();
	const latest = new Map<string, Record<string, Value>>();
	for (const { id, wrote } of oldestFirst) latest.set(id, { ...latest.get(id), ...wrote });
	const made = oldestFirst.filter((step) => step.set[DELETED] === true && step.wrote !== undefined);
	const parents = new Map(made.map(({ id, parent }) => [id, parent]));
	const stays = new Set<string>();
	for (const step of made) {
		const left = untouched(get(step.id), { ...step, wrote: latest.get(step.id) });
		if (Object.keys(left).length > 0) continue;
		let id: string | undefined = step.id;
		while (id !== undefined && parents.has(id)) {
			stays.add(id);
			id = parents.get(id);
		}
	}
	for (const { id, parent } of made) {
		if (stays.has(parent)) stays.add(id);
	}
	return stays;
}
