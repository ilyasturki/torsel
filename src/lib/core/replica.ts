import type { Clock } from './clock.ts';
import { formatClock, parseClock } from './clock.ts';
import { merge, sameRec } from './merge.ts';
import type { Rec } from './model.ts';
import { CREATED } from './model.ts';
import { keyOf } from './parts.ts';
import { MAX_SKEW_MS } from './protocol.ts';
import type { Workspace } from './workspace.ts';

/** The records here that a whole answer of the server lacks or holds older, once the answer is merged in. */
export function lacking(ws: Workspace, pushed: Rec[], received: Rec[]): string[] {
	const server = new Map([...pushed, ...received].map((rec) => [rec.id, rec]));
	return [...ws.records.values()]
		.filter((rec) => !sameRec(rec, server.get(rec.id)))
		.map((rec) => rec.id);
}

/** The server's answer to a push settles each key not edited since, even under an older clock than the one sent. */
export function settled(current: Rec, pushed: Rec, answer: Rec): Rec {
	const kept = { ...current.clocks };
	const answered = new Set(Object.keys(answer.clocks).map(keyOf));
	for (const key of Object.keys(kept)) {
		if (answered.has(keyOf(key)) && kept[key] === pushed.clocks[key]) delete kept[key];
	}
	return merge({ ...current, clocks: kept }, answer);
}

/** How the device's clock was wrong when it stamped what it hasn't sent. */
export type Correction = { device: string; since: Clock; shift: number; now: number };

/** A device's node in a clock is its id and one for the tab. */
export function nodeOf(device: string, tab: string): string {
	return `${device}-${tab}`;
}

/** The record with the keys this device stamped after `since` dated by the server's time. */
export function redated(rec: Rec, { device, since, shift, now }: Correction): Rec {
	const data = { ...rec.data };
	const clocks = { ...rec.clocks };
	const floor = parseClock(since);
	for (const [key, clock] of Object.entries(rec.clocks)) {
		const { wall, count, node } = parseClock(clock);
		// Once a clock jumped forward, what was stamped before the jump is still in the past, and right.
		if (!node.startsWith(`${device}-`) || clock <= since || (shift < 0 && wall <= now)) continue;
		const right = Math.min(wall + shift, now);
		clocks[key] =
			since !== '' && right <= floor.wall
				? formatClock(floor.wall, floor.count + 1 + count, node)
				: formatClock(right, count, node);
		const at = data[key];
		// A row placed between others keeps the time that places it.
		if (key === CREATED && typeof at === 'number' && Math.abs(at - wall) < MAX_SKEW_MS) {
			data[key] = at + right - wall;
		}
	}
	return { ...rec, data, clocks };
}
