import { describe, expect, it } from 'vitest';

import { MAX_AHEAD_MS, formatClock, parseClock, Hlc } from './clock.ts';
import type { Rec } from './model.ts';
import type { SharedTable } from './protocol.ts';
import { redated, settled, takeShared } from './replica.ts';
import { ownClock, sharedBase } from './shared.ts';
import { Workspace } from './workspace.ts';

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

describe('takeShared', () => {
	const at = (minutes: number): string => formatClock(NOW + minutes * 60_000, 0, 'owner');
	const held = (
		id: string,
		data: Rec['data'],
		minutes: number,
		kind: Rec['kind'] = 'row'
	): Rec => ({
		id,
		kind,
		base: 's_1_0123456789ab',
		parent: kind === 'table' ? 's_1_0123456789ab' : 't_1',
		data,
		clocks: Object.fromEntries(Object.keys(data).map((key) => [key, at(minutes)]))
	});
	const answer = (records: Rec[], whole: boolean): SharedTable => ({
		table: 't_1',
		base: sharedBase('s_1_0123456789ab', 'owner@example.com', 'editor'),
		changes: { records, watermark: 1, mark: 'm', whole }
	});
	const nothing = [new Map<string, Rec>(), new Set<string>()] as const;

	function guest(...records: Rec[]): Workspace {
		const ws = new Workspace();
		takeShared(
			ws,
			answer([held('t_1', { name: 'Sets' }, 0, 'table'), ...records], true),
			...nothing
		);
		return ws;
	}

	it('puts the owner’s word in the place of a write they refused, older as it is', () => {
		const ws = guest(held('r_1', { f_1: 'theirs' }, 9));

		takeShared(ws, answer([held('r_1', { f_1: 'the owner’s' }, 1)], false), ...nothing);

		expect(ws.get('r_1')?.data).toEqual({ f_1: 'the owner’s' });
	});

	it('keeps an edit not sent yet', () => {
		const ws = guest(held('r_1', { f_1: 'mine', f_2: 'old' }, 9));

		takeShared(
			ws,
			answer([held('r_1', { f_1: 'the owner’s', f_2: 'new' }, 5)], false),
			new Map(),
			new Set(['r_1'])
		);

		expect(ws.get('r_1')?.data.f_1).toBe('mine');
	});

	it('drops what a whole answer leaves out, but for a row not sent yet', () => {
		const ws = guest(held('r_1', { f_1: 'a' }, 1), held('r_2', { f_1: 'b' }, 1));

		takeShared(
			ws,
			answer([held('t_1', { name: 'Sets' }, 0, 'table')], true),
			new Map(),
			new Set(['r_2'])
		);

		expect(ws.rows('t_1').map((rec) => rec.id)).toEqual(['r_2']);
	});

	it('keeps the settings a guest gave a view here over the owner’s', () => {
		const view = held('v_1', { name: 'Grid', config: { sorts: [], frozen: 1 } }, 1, 'view');
		const ws = guest(view);
		ws.replace({
			...view,
			data: { name: 'Grid', config: { sorts: ['mine'], frozen: 1 } },
			clocks: { ...view.clocks, 'config/sorts': ownClock(at(2)) }
		});

		takeShared(
			ws,
			answer(
				[held('v_1', { name: 'All', config: { sorts: ['theirs'], frozen: 2 } }, 9, 'view')],
				false
			),
			...nothing
		);

		expect(ws.get('v_1')?.data).toEqual({ name: 'All', config: { sorts: ['mine'], frozen: 2 } });
	});

	it('never touches a record of the account’s own', () => {
		const ws = guest();
		const mine = { ...held('r_9', { f_1: 'mine' }, 1), base: 'b_1', parent: 't_9' };
		ws.put(mine);

		takeShared(ws, answer([held('r_9', { f_1: 'forged' }, 9)], false), ...nothing);

		expect(ws.get('r_9')).toEqual(mine);
	});

	it('takes no changes to a table it does not hold', () => {
		const ws = new Workspace();

		expect(takeShared(ws, answer([held('r_1', { f_1: 'a' }, 1)], false), ...nothing)).toBeNull();
		expect(ws.records.size).toBe(0);
	});
});
