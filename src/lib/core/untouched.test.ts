import { describe, expect, it } from 'vitest';

import { Hlc } from './clock.ts';
import { DELETED } from './model.ts';
import { staying, takeBack, untouched } from './untouched.ts';
import type { Step } from './untouched.ts';
import { Workspace } from './workspace.ts';

const at = { id: 'r1', kind: 'row' as const, base: 'b', parent: 't' };

function stepped(before: Record<string, string> | null, wrote: Record<string, string>) {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	if (before !== null) ws.stamp({ ...at, set: before }, hlc.tick());
	const { inverse } = ws.stamp({ ...at, set: wrote }, hlc.tick());
	const elsewhere = (set: Record<string, string | boolean | null>) =>
		ws.stamp({ ...at, set }, hlc.tick());
	const left = (step: Step) => untouched(ws.records.get(at.id), step);
	return { step: { ...inverse, wrote }, elsewhere, left };
}

describe('what a step may put back', () => {
	it('keeps the cells changed since and puts back the others', () => {
		const { step, elsewhere, left } = stepped({ a: '1', b: '2' }, { a: '3', b: '4' });
		elsewhere({ b: '9' });
		expect(left(step)).toEqual({ a: '1' });
	});

	it('takes a new record back only while nothing has been written to it since', () => {
		const { step, elsewhere, left } = stepped(null, { a: '1' });
		expect(left(step)).toEqual({ [DELETED]: true });
		elsewhere({ b: '2' });
		expect(left(step)).toEqual({});
	});

	it('puts back everything for a step that did not say what it wrote', () => {
		const { step, elsewhere, left } = stepped({ a: '1' }, { a: '2' });
		elsewhere({ a: '9' });
		expect(left({ ...step, wrote: undefined })).toEqual({ a: '1' });
	});

	it('deletes again a record brought back and untouched, not one written to since', () => {
		const { step, elsewhere, left } = stepped({ a: '1' }, { a: '2' });
		const redo: Step = {
			...step,
			set: { [DELETED]: true },
			wrote: { a: '2', [DELETED]: null }
		};
		expect(left(redo)).toEqual({ [DELETED]: true });
		elsewhere({ a: '9' });
		expect(left(redo)).toEqual({});
	});
});

describe('taking back a change to the choices of a field', () => {
	const field = { id: 'f_1', kind: 'field' as const, base: 'b', parent: 't' };
	const listed = (...names: string[]) => names.map((name) => ({ name, color: null }));

	function added(from: string[], names: string[], since: string[]) {
		const ws = new Workspace();
		const hlc = new Hlc('test');
		const write = (list: string[]) =>
			ws.stamp({ ...field, set: { choices: listed(...list) } }, hlc.tick()).inverse;
		write(from);
		const step: Step = { ...write(names), wrote: { choices: listed(...names) } };
		write(since);
		const { change, left } = takeBack(ws.records.get('f_1'), step);
		if (change !== null) ws.stamp(change, hlc.tick());
		return { left, choices: ws.field('f_1')?.choices.map((choice) => choice.name) };
	}

	it('says nothing stays when another choice was added since', () => {
		expect(added(['A'], ['A', 'B'], ['A', 'B', 'C'])).toEqual({ left: false, choices: ['A', 'C'] });
	});

	it('leaves the choice changed since, takes back the other, and says so', () => {
		const ws = new Workspace();
		const hlc = new Hlc('test');
		const write = (choices: { name: string; color: string | null }[]) =>
			ws.stamp({ ...field, set: { choices } }, hlc.tick()).inverse;
		write(listed('A'));
		const step: Step = {
			...write(listed('A', 'B', 'C')),
			wrote: { choices: listed('A', 'B', 'C') }
		};
		write([...listed('A', 'B'), { name: 'C', color: 'red' }]);
		expect(takeBack(ws.records.get('f_1'), step)).toMatchObject({
			left: true,
			change: { parts: ['B'] }
		});
	});
});

describe('what a take-back leaves in place', () => {
	it('takes back a linked table its source has run since', () => {
		const { step, elsewhere, left } = stepped({}, {});
		const made: Step = {
			...step,
			set: { [DELETED]: true },
			wrote: { name: 'Watched', source: 'never run' }
		};
		elsewhere({ name: 'Watched', source: 'run now' });
		expect(left(made)).toEqual({ [DELETED]: true });
		elsewhere({ name: 'Films' });
		expect(left(made)).toEqual({});
	});

	it('keeps a table whose new row was written to since, with all made inside it', () => {
		const ws = new Workspace();
		const hlc = new Hlc('test');
		const made = [
			{ id: 't', kind: 'table' as const, base: 'b', parent: 'b' },
			{ id: 'f_1', kind: 'field' as const, base: 'b', parent: 't' },
			{ id: 'r1', kind: 'row' as const, base: 'b', parent: 't' },
			{ id: 'r2', kind: 'row' as const, base: 'b', parent: 't' }
		];
		const steps: Step[] = made
			.map((record) => {
				const set = { name: record.id };
				const { inverse } = ws.stamp({ ...record, set }, hlc.tick());
				return { ...inverse, wrote: set };
			})
			.toReversed();
		const get = (id: string) => ws.records.get(id);

		expect([...staying(get, steps)]).toEqual([]);
		ws.stamp({ ...made[2], set: { name: 'edited' } }, hlc.tick());
		expect([...staying(get, steps)].toSorted()).toEqual(['f_1', 'r1', 'r2', 't']);
	});
});
