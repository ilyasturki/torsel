import { onDestroy, untrack } from 'svelte';

import type { Picker } from '../core/events.ts';
import { dismissedPicker } from './events.ts';

/** Counts a picker that closes on the value it opened with. */
export function watchPicker(picker: Picker, open: () => boolean, value: () => unknown): void {
	let before: string | undefined;

	const closed = (): void => {
		if (before !== undefined && JSON.stringify(value()) === before) dismissedPicker(picker);
		before = undefined;
	};

	// Not in a teardown: there, what changed with `open` still reads as it was.
	$effect(() => {
		const shown = open();
		untrack(() => {
			if (shown) before ??= JSON.stringify(value());
			else closed();
		});
	});
	onDestroy(() => queueMicrotask(closed));
}
