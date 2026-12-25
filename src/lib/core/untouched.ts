import { PATH, SOURCE } from './access.ts';
import { DELETED } from './model.ts';
import type { Change, Rec, Value } from './model.ts';
import { compositeOf, partsMoved } from './parts.ts';

/** A change that puts back what a step replaced; `wrote` is what that step put there. */
export type Step = Change & { wrote?: Record<string, Value> };

const same = (a: Value | undefined, b: Value | undefined): boolean =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What of `set` may still be put back: a cell changed since the step, from elsewhere, stays. */
export function untouched(
	rec: Rec | undefined,
	{ set, wrote, parts }: Step
): Record<string, Value> {
	// A step kept before steps said what they wrote.
	if (wrote === undefined || rec === undefined) return set;
	const composite = compositeOf(rec.kind);
	const ours = (key: string): boolean =>
		key === composite
			? partsMoved(rec.data[key], wrote[key] ?? null).length === 0
			: same(rec.data[key], wrote[key]);
	// Taking a new record back takes all of it: not one written to since.
	if (set[DELETED] === true && wrote[DELETED] !== true) {
		// A source's own runs rewrite its table's mark and its fields' choices; the server, a
		// moved table's former spaces.
		const all = Object.keys({ ...rec.data, ...wrote }).filter(
			(key) =>
				key !== SOURCE && key !== 'formerly' && !(key === 'choices' && rec.data[PATH] != null)
		);
		return rec.data[DELETED] === true || all.every(ours) ? set : {};
	}
	return Object.fromEntries(
		Object.entries(set).filter(([key, to]) =>
			key === composite && parts !== undefined
				? partsLeft(rec, { set, wrote, parts }, key).length > 0
				: ours(key) || same(rec.data[key], to)
		)
	);
}

type Parts = { set: Change['set']; wrote: Record<string, Value>; parts: string[] };

function partsLeft(rec: Rec, { set, wrote, parts }: Parts, key: string): string[] {
	const now = rec.data[key];
	const since = new Set(partsMoved(now, wrote[key] ?? null, parts));
	const other = new Set(partsMoved(now, set[key], parts));
	return parts.filter((part) => !since.has(part) || !other.has(part));
}

/** The step without what changed since, null when nothing of it is left; `left` says something stays as it is. */
export function takeBack(rec: Rec | undefined, step: Step): { change: Step | null; left: boolean } {
	const set = untouched(rec, step);
	const count = Object.keys(set).length;
	const { wrote, parts } = step;
	const key = compositeOf(step.kind);
	const split = rec && wrote && parts && key !== undefined && key in set;
	const kept = split ? partsLeft(rec, { set, wrote, parts }, key) : parts;
	return {
		change: count === 0 ? null : { ...step, set, ...(kept && { parts: kept }) },
		left: count < Object.keys(step.set).length || (kept?.length ?? 0) < (parts?.length ?? 0)
	};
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
