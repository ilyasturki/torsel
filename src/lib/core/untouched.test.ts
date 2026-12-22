import { describe, expect, it } from 'vitest';

import { Hlc } from './clock.ts';
import { DELETED } from './model.ts';
import { untouched } from './untouched.ts';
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
