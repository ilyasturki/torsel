import { describe, expect, it } from 'vitest';

import { formatClock } from './clock.ts';
import { merge, sameRec } from './merge.ts';
import type { Change, Rec, Value } from './model.ts';
import { settled } from './replica.ts';
import { Workspace } from './workspace.ts';

const at = (time: number, node = 'n'): string => formatClock(time, 0, node);

const rec = (kind: 'field' | 'view', key: string, value: Value): Rec => ({
	id: 'x',
	kind,
	base: 'b',
	parent: 't',
	data: { [key]: value },
	clocks: { [key]: at(1) }
});

const field = rec('field', 'choices', [
	{ name: 'Rock', color: 'red' },
	{ name: 'Jazz', color: null }
]);
const view = rec('view', 'config', { group: 'f_a', widths: { f_a: 80 } });

function edit(from: Rec, value: Value, time: number, node = 'n'): Rec {
	const ws = new Workspace();
	ws.put(from);
	const key = from.kind === 'field' ? 'choices' : 'config';
	const { id, kind, base, parent } = from;
	return ws.stamp({ id, kind, base, parent, set: { [key]: value } }, at(time, node)).rec;
}

const names = (of: Rec): string[] =>
	(of.data.choices as { name: string }[]).map(({ name }) => name);

const listed = (...all: string[]): Value => all.map((name) => ({ name, color: null }));

const rock = { name: 'Rock', color: 'red' };

describe('two devices changing one list of choices', () => {
	it('keep the choice each added', () => {
		const a = edit(field, [rock, ...(listed('Jazz', 'Soul') as [])], 2, 'a');
		const b = edit(field, [rock, ...(listed('Jazz', 'Funk') as [])], 3, 'b');
		expect(names(merge(a, b))).toEqual(['Rock', 'Jazz', 'Funk', 'Soul']);
		expect(sameRec(merge(a, b), merge(b, a))).toBe(true);
	});

	it('keep a choice added while the other device orders, colours or removes', () => {
		const added = edit(field, [rock, ...(listed('Jazz', 'Soul') as [])], 2, 'a');
		const turned = edit(field, [...(listed('Jazz') as []), rock], 3, 'b');
		expect(names(merge(added, turned))).toEqual(['Jazz', 'Rock', 'Soul']);
		const removed = edit(field, [rock], 3, 'b');
		expect(names(merge(added, removed))).toEqual(['Rock', 'Soul']);
	});

	it('put a removed choice back where it was', () => {
		const three = rec('field', 'choices', listed('A', 'B', 'C'));
		const without = edit(three, listed('A', 'C'), 2);
		expect(names(edit(without, listed('A', 'B', 'C'), 3))).toEqual(['A', 'B', 'C']);
	});

	it('leave nothing of what was written before a type with no choices', () => {
		const added = edit(field, listed('Rock', 'Jazz', 'Soul'), 2);
		expect(merge(added, edit(field, null, 3)).data.choices).toBeNull();
	});
});

describe('two devices changing one view', () => {
	it('keep both settings', () => {
		const a = edit(view, { group: 'f_a', widths: { f_a: 80 }, tall: true }, 2, 'a');
		const b = edit(view, { group: 'f_a', widths: { f_a: 120 } }, 3, 'b');
		expect(merge(a, b).data.config).toEqual({ group: 'f_a', widths: { f_a: 120 }, tall: true });
	});

	it('keep a setting taken out', () => {
		const a = edit(view, { widths: { f_a: 80 } }, 2, 'a');
		const b = edit(view, { group: 'f_a', widths: { f_a: 120 } }, 3, 'b');
		expect(merge(b, a).data.config).toEqual({ widths: { f_a: 120 } });
	});

	it('settle on the answer of the server, and keep what was changed since', () => {
		const pushed = edit(view, { ...(view.data.config as object), tall: true }, 5);
		const current = edit(pushed, { ...(pushed.data.config as object), group: 'f_b' }, 6);
		const answer = rec('view', 'config', { group: 'f_a', totals: {} });
		expect(settled(current, pushed, answer).data.config).toEqual({ group: 'f_b', totals: {} });
	});
});

describe('taking a change back after another device wrote', () => {
	/** A device's change, another's write on top of it, then the first one's undo. */
	function undone(from: Rec, mine: Value, theirs: Value): { ws: Workspace; redo: Change } {
		const key = from.kind === 'field' ? 'choices' : 'config';
		const { id, kind, base, parent } = from;
		const ws = new Workspace();
		ws.put(from);
		const made = ws.stamp({ id, kind, base, parent, set: { [key]: mine } }, at(2, 'a'));
		ws.put(edit(made.rec, theirs, 3, 'b'));
		return { ws, redo: ws.stamp(made.inverse, at(4, 'a')).inverse };
	}

	it('leaves the choice the other added, on undo and on redo', () => {
		const { ws, redo } = undone(
			field,
			listed('Rock', 'Jazz', 'Soul'),
			listed('Rock', 'Jazz', 'Soul', 'Funk')
		);
		expect(names(ws.get('x') as Rec)).toEqual(['Rock', 'Jazz', 'Funk']);
		expect(names(ws.stamp(redo, at(5, 'a')).rec)).toEqual(['Rock', 'Jazz', 'Soul', 'Funk']);
	});

	it('takes back only the setting it changed', () => {
		const from = view.data.config as { [key: string]: Value };
		const { ws, redo } = undone(
			view,
			{ ...from, tall: true },
			{ ...from, tall: true, group: 'f_b' }
		);
		expect(ws.get('x')?.data.config).toEqual({ group: 'f_b', widths: { f_a: 80 } });
		expect(ws.stamp(redo, at(5, 'a')).rec.data.config).toEqual({
			group: 'f_b',
			widths: { f_a: 80 },
			tall: true
		});
	});
});

it('reaches the same record whatever the order writes arrive in', () => {
	let seed = 7;
	const random = (below: number): number => {
		seed = (seed * 48_271) % 2_147_483_647;
		return seed % below;
	};
	const pool = ['A', 'B', 'C', 'D', 'Rock', 'Jazz'];
	for (let run = 0; run < 300; run += 1) {
		const devices = [field, field, field];
		for (let step = 0; step < 9; step += 1) {
			const who = random(3);
			const picked = pool
				.filter(() => random(2) === 0)
				.sort(() => random(3) - 1)
				.map((name) => ({ name, color: random(2) === 0 ? 'red' : null }));
			const value = random(12) === 0 ? null : picked;
			devices[who] = edit(devices[who], value, step + 2, `d${who}`);
			if (random(3) === 0) devices[who] = merge(devices[who], devices[random(3)]);
		}
		const [a, b, c] = devices;
		const one = merge(merge(a, b), c);
		expect(merge(c, merge(b, a))).toEqual(one);
		expect(merge(merge(a, c), merge(b, c))).toEqual(one);
		expect(merge(one, a)).toEqual(one);
	}
});
