import { untrack } from 'svelte';

import type { Picker } from '../core/events.ts';
import { dismissedPicker } from './events.ts';

/** Counts a picker that closes on the value it opened with. */
export function watchPicker(picker: Picker, open: () => boolean, value: () => unknown): void {
	$effect(() => {
		if (!open()) return;
		const before = untrack(() => JSON.stringify(value()));
		return () => {
			if (JSON.stringify(value()) === before) dismissedPicker(picker);
		};
	});
}
