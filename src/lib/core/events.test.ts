import { describe, expect, it } from 'vitest';

import { readEvent, VERSION } from './events.ts';

const sent = {
	name: 'row_added',
	at: 1,
	seq: 2,
	session: 'abcd1234',
	screen: 'form',
	data: { from: 'form', taps: 4, pause: 75, seconds: 9 }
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

	it('takes a place in a file of our build and nothing someone could write', () => {
		const failed = (place: string) =>
			readEvent({ ...sent, name: 'script_error', data: { kind: 'TypeError', place } });

		for (const file of [
			'B4FC1tuH.js',
			'app.ByVz2J0r.js',
			'start.Cv3RCQ58.js',
			'12.D7t80Xnh.js',
			'sqlite3-worker1-C2sY9HiO.js',
			'sqlite3-opfs-async-proxy.DeAec6oc.js'
		]) {
			expect(failed(`${file}:1:2045`), file).not.toBeNull();
		}
		for (const place of [
			'https://torsel.app/app/t/restos:1:2',
			'chez-gaston.js:1:2',
			'Chez_Gaston_a_midi.js:1:2',
			'Gaston.svelte:1:2',
			'B4FC1tuH.js',
			'B4FC1tuH.js:1'
		]) {
			expect(failed(place), place).toBeNull();
		}
	});

	it('knows a released version from free text', () => {
		for (const version of ['0.0.0', '2026.12.4', '2026.12.25.10']) {
			expect(VERSION.test(version), version).toBe(true);
		}
		for (const version of ['Chez-Gaston', '1.0', 'v2026.12.4', '2026.12.4-gaston']) {
			expect(VERSION.test(version), version).toBe(false);
		}
	});
});
