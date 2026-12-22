import { describe, expect, it } from 'vitest';

import { MAX_AHEAD_MS, formatClock, parseClock, Hlc } from './clock.ts';
import type { Rec } from './model.ts';
import { redated, settled } from './replica.ts';

const NOW = Date.UTC(2026, 5, 1, 12);
const HOUR = 3_600_000;
const YEAR = 365 * 24 * HOUR;

const row = (data: Rec['data'], clocks: Rec['clocks']): Rec => ({
	id: 'r_1',
	kind: 'row',
	base: 'b_1',
	parent: 't_1',
	data,
	clocks
});

const wallOf = (rec: Rec, key: string): number => parseClock(rec.clocks[key]).wall;

describe('a clock from the future', () => {
	it('is passed for the write that replaces it, and drags no other write along', () => {
		const hlc = new Hlc('me', () => NOW);
		const future = formatClock(NOW + YEAR, 0, 'other');

		hlc.observe(future);
		expect(parseClock(hlc.tick()).wall).toBe(NOW);
		expect(hlc.tick(future) > future).toBe(true);
		expect(parseClock(hlc.tick()).wall).toBe(NOW);
	});

	it('is followed while it stays within what two devices may differ by', () => {
		const hlc = new Hlc('me', () => NOW);
		const ahead = formatClock(NOW + MAX_AHEAD_MS, 3, 'other');
		hlc.observe(ahead);
		expect(hlc.tick() > ahead).toBe(true);
	});
});

describe('redated', () => {
	const mine = (wall: number, count = 0): string => formatClock(wall, count, 'dev-tab');
	const since = formatClock(NOW - 24 * HOUR, 0, 'srv');

	it('brings what a slow device wrote to when it was written, its creation time with it', () => {
		const wrong = NOW - 2 * HOUR;
		const rec = redated(row({ _at: wrong, f_a: 'x' }, { _at: mine(wrong), f_a: mine(wrong, 1) }), {
			device: 'dev',
			since,
			shift: HOUR,
			now: NOW
		});
		expect(wallOf(rec, 'f_a')).toBe(NOW - HOUR);
		expect(rec.data._at).toBe(NOW - HOUR);
	});

	it('brings back what a fast device wrote, and leaves what it wrote before its clock jumped', () => {
		const rec = redated(
			row({ f_a: 'x', f_b: 'y' }, { f_a: mine(NOW + YEAR), f_b: mine(NOW - HOUR) }),
			{
				device: 'dev',
				since,
				shift: -YEAR,
				now: NOW
			}
		);
		expect(wallOf(rec, 'f_a')).toBe(NOW);
		expect(wallOf(rec, 'f_b')).toBe(NOW - HOUR);
	});

	it('never dates an edit before the last exchange, whose values it replaced', () => {
		const rec = redated(row({ f_a: 'x' }, { f_a: mine(NOW + YEAR) }), {
			device: 'dev',
			since,
			shift: -2 * YEAR,
			now: NOW
		});
		expect(rec.clocks.f_a > since).toBe(true);
	});

	it('leaves other devices’ writes and what was already sent', () => {
		const clocks = { f_a: formatClock(NOW + YEAR, 0, 'other-tab'), f_b: mine(NOW - 48 * HOUR) };
		const rec = row({ f_a: 'x', f_b: 'y' }, clocks);
		expect(redated(rec, { device: 'dev', since, shift: HOUR, now: NOW })).toEqual(rec);
	});
});

describe('settled', () => {
	const at = (wall: number): string => formatClock(wall, 0, 'dev-tab');

	it('takes the older clock the server gave a future one, but not over an edit made meanwhile', () => {
		const pushed = row({ f_a: 'x', f_b: 'y' }, { f_a: at(NOW + YEAR), f_b: at(NOW + YEAR) });
		const answer = row({ f_a: 'x', f_b: 'y' }, { f_a: at(NOW), f_b: at(NOW) });
		const current = row(
			{ f_a: 'x', f_b: 'later' },
			{ f_a: at(NOW + YEAR), f_b: at(NOW + YEAR + 1) }
		);
		expect(settled(current, pushed, answer)).toEqual(
			row({ f_a: 'x', f_b: 'later' }, { f_a: at(NOW), f_b: at(NOW + YEAR + 1) })
		);
	});
});
