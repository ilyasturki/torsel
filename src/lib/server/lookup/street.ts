import { km, REACH_KM } from './france.ts';
import { fold } from './match.ts';

export type Street = {
	/** With its house number, when it has one. */
	street: string;
	postcode: string;
	city: string;
	country: string;
	at: [number, number] | null;
};

// Words a street is often typed without.
const SMALL = new Set(['d', 'de', 'des', 'du', 'l', 'la', 'le', 'les']);

// Short forms that are not the beginning of the word they stand for.
const SHORT: Record<string, string> = {
	bd: 'boulevard',
	bld: 'boulevard',
	fbg: 'faubourg',
	fg: 'faubourg',
	rte: 'route',
	st: 'saint',
	ste: 'sainte'
};

const words = (text: string): string[] =>
	fold(text)
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

const begins = (word: string, typed: string): boolean =>
	word.startsWith(typed) || (Object.hasOwn(SHORT, typed) && word === SHORT[typed]);

type Parts = { number: string | null; road: string[] };

function parts(text: string): Parts {
	const all = words(text);
	if (!/^\d/u.test(all[0] ?? '')) return { number: null, road: all };
	const taken = /^(?:bis|ter|quater)$/u.test(all[1] ?? '') ? 2 : 1;
	return { number: all.slice(0, taken).join(''), road: all.slice(taken) };
}

/** Lowest best: 0 word for word, 1 words skipped or town typed, 2 number lacking; null no match. */
function tier(typed: Parts, one: Street): number | null {
	const { number, road } = parts(one.street);
	if (typed.number !== null && number !== null) {
		const whole = typed.road.length > 0;
		if (whole ? number !== typed.number : !number.startsWith(typed.number)) return null;
	}
	const town = words(`${one.postcode} ${one.city} ${one.country}`);
	let at = 0;
	let skipped = false;
	let inTown = false;
	for (const word of typed.road) {
		const next = inTown ? -1 : road.findIndex((each, i) => i >= at && begins(each, word));
		if (next !== -1) {
			skipped ||= road.slice(at, next).some((each) => !SMALL.has(each));
			at = next + 1;
		} else if (at > 0 && town.some((each) => begins(each, word))) inTown = true;
		else if (!SMALL.has(word)) return null;
	}
	if (typed.road.length > 0 && at === 0) return null;
	if (typed.number !== null && number === null) return 2;
	return skipped || inTown ? 1 : 0;
}

/** Within reach, then best tier, then nearest; of two sources' same street the first listed wins. */
export function matching<T extends Street>(
	q: string,
	found: T[],
	near: [number, number] | null
): T[] {
	const typed = parts(q);
	const seen = new Set<string>();
	const kept: { one: T; tier: number; far: number }[] = [];
	for (const one of found) {
		const rank = tier(typed, one);
		if (rank === null) continue;
		const { number, road } = parts(one.street);
		const where = [...road, ...words(`${one.postcode} ${one.city}`)].join(' ');
		const key = `${number ?? ''} ${where}`;
		if (seen.has(key)) continue;
		seen.add(key);
		if (number !== null) seen.add(` ${where}`);
		const far = near === null || one.at === null ? 0 : km(near, one.at);
		kept.push({ one, tier: rank, far });
	}
	const out = ({ far }: { far: number }): number => Number(far > REACH_KM);
	return kept
		.sort((a, b) => out(a) - out(b) || a.tier - b.tier || a.far - b.far)
		.map(({ one }) => one);
}
