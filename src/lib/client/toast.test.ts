import { expect, it, vi } from 'vitest';

import { runToastAction, showToast } from './toast.svelte.ts';

vi.hoisted(() => Object.assign(globalThis, { $state: <T>(value: T): T => value }));
vi.mock('./app.svelte.ts', () => ({ app: {} }));

it('ignores a second tap on the toast an action put up, not the toast of a later change', () => {
	const ran: string[] = [];
	showToast('first', () => {
		ran.push('first');
		showToast('answer', () => ran.push('answer'));
	});
	runToastAction();
	runToastAction();
	expect(ran).toEqual(['first']);

	showToast('next change', () => ran.push('next change'));
	runToastAction();
	expect(ran).toEqual(['first', 'next change']);
});
