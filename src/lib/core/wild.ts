import { spend } from './patience.ts';

/** A run of any length, or the test of one character. */
export type Part = 'run' | ((char: string) => boolean);

const any = (): boolean => true;

/** Whether the whole text fits the parts; a run covers only what `over` accepts. */
export function fits(
	parts: Part[],
	text: string[],
	over: (char: string) => boolean = any
): boolean {
	let part = 0;
	let at = 0;
	let run = -1;
	let from = 0;

	while (at < text.length) {
		spend();
		const next = parts[part];
		if (next === 'run') {
			run = part;
			part += 1;
			from = at;
		} else if (next?.(text[at]) === true) {
			part += 1;
			at += 1;
		} else if (run >= 0 && over(text[from])) {
			from += 1;
			at = from;
			part = run + 1;
		} else {
			return false;
		}
	}
	while (parts[part] === 'run') part += 1;
	return part === parts.length;
}

const folded = (char: string): string => (char >= 'A' && char <= 'Z' ? char.toLowerCase() : char);

/** SQLite's LIKE. */
export function like(pattern: string, text: string, escape: string | null = null): boolean {
	const parts: Part[] = [];
	const chars = Array.from(pattern);
	for (let i = 0; i < chars.length; i += 1) {
		let char: string | undefined = chars[i];
		if (char === escape) {
			i += 1;
			char = chars[i];
			if (char === undefined) return false;
		} else if (char === '%' || char === '_') {
			parts.push(char === '%' ? 'run' : any);
			continue;
		}
		const wanted = folded(char);
		parts.push((one) => folded(one) === wanted);
	}
	return fits(parts, Array.from(text));
}

function inSet(set: string[], not: boolean): (char: string) => boolean {
	return (char) => {
		let found = false;
		for (let i = 0; i < set.length; i += 1) {
			spend();
			if (set[i + 1] === '-' && i + 2 < set.length) {
				found ||= set[i] <= char && char <= set[i + 2];
				i += 2;
			} else {
				found ||= set[i] === char;
			}
		}
		return found !== not;
	};
}

/** SQLite's GLOB. */
export function glob(pattern: string, text: string): boolean {
	const parts: Part[] = [];
	const chars = Array.from(pattern);
	for (let i = 0; i < chars.length; i += 1) {
		const char = chars[i];
		if (char === '*' || char === '?') {
			parts.push(char === '*' ? 'run' : any);
		} else if (char === '[') {
			const not = chars[i + 1] === '^';
			const start = i + (not ? 2 : 1);
			const end = chars.indexOf(']', start + 1);
			if (end < 0) return false;
			parts.push(inSet(chars.slice(start, end), not));
			i = end;
		} else {
			parts.push((one) => one === char);
		}
	}
	return fits(parts, Array.from(text));
}

const FAST = 10_000_000;

/** `text.indexOf(wanted, from)`, stopped in time whatever the two hold. */
export function indexIn(text: string, wanted: string, from = 0): number {
	const last = text.length - wanted.length;
	if ((last - from) * wanted.length < FAST) {
		spend(16);
		return text.indexOf(wanted, from);
	}
	for (let at = from; at <= last; at += 1) {
		let same = 0;
		while (same < wanted.length && text[at + same] === wanted[same]) same += 1;
		spend(same + 1);
		if (same === wanted.length) return at;
	}
	return -1;
}

/** `text` cut at every `wanted`. */
export function cut(text: string, wanted: string): string[] {
	const out: string[] = [];
	let from = 0;
	for (let at = indexIn(text, wanted); at >= 0; at = indexIn(text, wanted, from)) {
		out.push(text.slice(from, at));
		from = at + wanted.length;
	}
	out.push(text.slice(from));
	return out;
}
