import type { Clock } from './clock.ts';
import type { Change, Kind, Rec, Value } from './model.ts';

/** The part of a record several devices may change at once, and the prefix of its parts' clocks. */
const COMPOSITE: Partial<Record<Kind, string>> = { field: 'choices', view: 'config' };

export function compositeOf(kind: Kind): string | undefined {
	return COMPOSITE[kind];
}

/** The key a clock dates: `config/tall` dates the setting `tall` of `config`. */
export function keyOf(clockKey: string): string {
	const at = clockKey.indexOf('/');
	return at === -1 ? clockKey : clockKey.slice(0, at);
}

type Side = { value: Value | undefined; clocks: Record<string, Clock> };

type Item = { name: string; color?: Value; at: number };

/** A list of choices by name, each with the rank that places it; a map of settings as it is. */
function partsOf(value: Value | undefined): Map<string, Value> {
	if (typeof value !== 'object' || value === null) return new Map();
	if (!Array.isArray(value)) return new Map(Object.entries(value));
	const parts = new Map<string, Value>();
	for (const [index, item] of value.entries()) {
		if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
		if (typeof item.name !== 'string') continue;
		parts.set(item.name, { ...item, at: typeof item.at === 'number' ? item.at : index });
	}
	return parts;
}

function whole(key: string, parts: Map<string, Value>): Value {
	if (key !== 'choices') {
		return Object.fromEntries([...parts].sort(([a], [b]) => (a < b ? -1 : 1)));
	}
	return ([...parts.values()] as Item[]).sort(
		(a, b) => a.at - b.at || (a.name < b.name ? -1 : 1)
	) as Value;
}

/** The later write of each part; one with no clock of its own is as old as the key's last whole write. */
export function mergeParts(key: string, mine: Side, theirs: Side): Side {
	const base = [mine.clocks[key] ?? '', theirs.clocks[key] ?? ''];
	const latest = base[0] >= base[1] ? base[0] : base[1];
	const clocks: Record<string, Clock> = latest === '' ? {} : { [key]: latest };
	const held = [partsOf(mine.value), partsOf(theirs.value)];
	const names = new Set([...held[0].keys(), ...held[1].keys()]);
	for (const side of [mine, theirs]) {
		for (const at of Object.keys(side.clocks)) {
			if (at !== key && keyOf(at) === key) names.add(at.slice(key.length + 1));
		}
	}

	const parts = new Map<string, Value>();
	for (const name of names) {
		const at = `${key}/${name}`;
		const [a, b] = [mine, theirs].map(({ clocks: dated }, side) => {
			const own = dated[at] ?? '';
			return own > base[side] ? own : base[side];
		});
		const clock = a >= b ? a : b;
		// No clock on either side: not a write.
		if (clock === '') continue;
		const value = held[a >= b ? 0 : 1].get(name);
		if (value !== undefined) parts.set(name, value);
		if (clock > latest) clocks[at] = clock;
	}

	const dated = Object.keys(clocks).some((at) => at !== key);
	return {
		value: dated ? whole(key, parts) : base[0] >= base[1] ? mine.value : theirs.value,
		clocks
	};
}

/** The list with the rank of each choice: the one it had while the order holds, else one past the choice before it. */
function ranked(before: Value, after: Value): Value {
	const held = partsOf(before);
	let last = -1;
	return [...partsOf(after)].map(([name, item]) => {
		const own = (held.get(name) as Item | undefined)?.at;
		last = own !== undefined && own > last ? own : last + 1;
		return { ...(item as Item), at: last };
	});
}

const same = (a: Value | undefined, b: Value | undefined): boolean =>
	JSON.stringify(a) === JSON.stringify(b);

/** `current` with the named parts as `from` has them, one `from` lacks taken out. */
export function withParts(
	key: string,
	current: Value | undefined,
	from: Value,
	names: string[]
): Value {
	if (typeof current !== 'object' || current === null || from === null) return from;
	const [parts, source] = [partsOf(current), partsOf(from)];
	for (const name of names) {
		const value = source.get(name);
		if (value === undefined) parts.delete(name);
		else parts.set(name, value);
	}
	return whole(key, parts);
}

/** The parts of `key` an action changed on a record, from its before-values; undefined when it wrote the key whole. */
export function partsWritten(before: Change[], id: string, key: string): string[] | undefined {
	const taken = before.filter((change) => change.id === id && key in change.set);
	return taken.length > 0 && taken.every((change) => change.parts !== undefined)
		? taken.flatMap((change) => change.parts ?? [])
		: undefined;
}

/** The parts, or those named, that `now` no longer holds as `written` has them, a choice's rank aside. */
export function partsMoved(now: Value | undefined, written: Value, names?: string[]): string[] {
	const ranks = Array.isArray(written) || Array.isArray(now);
	const bare = (part: Value | undefined): Value | undefined =>
		ranks && part !== undefined ? { ...(part as Item), at: 0 } : part;
	const [current, wrote] = [partsOf(now), partsOf(written)];
	return [...new Set(names ?? [...current.keys(), ...wrote.keys()])].filter(
		(name) => !same(bare(current.get(name)), bare(wrote.get(name)))
	);
}

/** What a write of the key changes, part by part; null when it writes the key whole. */
export function changedParts(
	key: string,
	before: Value | undefined,
	after: Value
): { value: Value; keys: string[] } | null {
	const splits = (value: Value | undefined): value is Value =>
		typeof value === 'object' && value !== null;
	if (!splits(before) || !splits(after)) return null;
	const value = key === 'choices' ? ranked(before, after) : after;
	const [was, now] = [partsOf(before), partsOf(value)];
	const keys = [...new Set([...was.keys(), ...now.keys()])]
		.filter((name) => !same(was.get(name), now.get(name)))
		.map((name) => `${key}/${name}`);
	return { value, keys };
}

/** The keys whose stored value a record's clocks would change. */
export function movedKeys(existing: Rec | undefined, incoming: Rec): string[] {
	const moved = Object.entries(incoming.clocks).filter(([at, clock]) => {
		const mine = existing?.clocks[at];
		const base = existing?.clocks[keyOf(at)];
		return (mine === undefined || clock > mine) && (base === undefined || clock > base);
	});
	return [...new Set(moved.map(([at]) => keyOf(at)))];
}
