import type { Rec, Value } from './model.ts';
import { compositeOf, keyOf, mergeParts } from './parts.ts';

function sameValue(a: Value | undefined, b: Value | undefined): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

export function merge(local: Rec | undefined, incoming: Rec): Rec {
	if (local === undefined) {
		return { ...incoming, data: { ...incoming.data }, clocks: { ...incoming.clocks } };
	}

	const data: Record<string, Value> = { ...local.data };
	const clocks = { ...local.clocks };

	const composite = compositeOf(local.kind);
	const ofComposite = (key: string): boolean => composite !== undefined && keyOf(key) === composite;

	if (composite !== undefined && Object.keys(incoming.clocks).some(ofComposite)) {
		const merged = mergeParts(
			composite,
			{ value: data[composite], clocks },
			{ value: incoming.data[composite], clocks: incoming.clocks }
		);
		for (const key of Object.keys(clocks).filter(ofComposite)) delete clocks[key];
		Object.assign(clocks, merged.clocks);
		data[composite] = merged.value ?? null;
	}

	for (const [key, clock] of Object.entries(incoming.clocks)) {
		if (ofComposite(key)) continue;
		const mine = clocks[key];
		// Equal clocks name the same write, so either side's value is the same value.
		if (mine === undefined || clock > mine) {
			clocks[key] = clock;
			data[key] = incoming.data[key] ?? null;
		}
	}

	return { ...local, data, clocks };
}

export function sameRec(a: Rec | undefined, b: Rec | undefined): boolean {
	if (a === undefined || b === undefined) {
		return a === b;
	}

	const keys = new Set([...Object.keys(a.clocks), ...Object.keys(b.clocks)]);

	for (const key of keys) {
		if (a.clocks[key] !== b.clocks[key] || !sameValue(a.data[key], b.data[key])) {
			return false;
		}
	}

	return true;
}

/** The newest clock of a record, or of these keys of it and their parts. */
export function latestClock(rec: Rec | undefined, keys?: string[]): string {
	let latest = '';

	for (const [key, clock] of Object.entries(rec?.clocks ?? {})) {
		if (keys !== undefined && !keys.some((asked) => keyOf(asked) === keyOf(key))) continue;
		if (clock > latest) {
			latest = clock;
		}
	}

	return latest;
}
