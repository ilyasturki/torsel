import { describe, expect, it } from 'vitest';

import { readEvent } from './events.ts';

const sent = {
	name: 'row_added',
	at: 1,
	seq: 2,
	session: 'abcd1234',
	screen: 'form',
	data: { from: 'form', taps: 4, seconds: 9 }
};

describe('readEvent', () => {
	it('leaves out whatever the list does not name', () => {
		const read = readEvent({
			...sent,
			title: 'Restos',
			data: { ...sent.data, value: 'Chez Jo', id: 'r_1' }
		});

		expect(read).toEqual(sent);
	});

	it('refuses an event off the list, and a value off its enum', () => {
		expect(readEvent({ ...sent, name: 'signup' })).toBeNull();
		expect(readEvent({ ...sent, screen: 'musculation' })).toBeNull();
		expect(readEvent({ ...sent, data: { ...sent.data, from: 'Dépenses' } })).toBeNull();
		expect(readEvent({ ...sent, data: { ...sent.data, taps: -1 } })).toBeNull();
	});

	it('takes a place in a file and nothing that reads as an address', () => {
		const failed = (place: string) =>
			readEvent({ ...sent, name: 'script_error', data: { kind: 'TypeError', place } });

		expect(failed('CkV2.a1-b.js:1:2045')).not.toBeNull();
		expect(failed('https://torsel.app/app/t/restos:1:2')).toBeNull();
	});
});
