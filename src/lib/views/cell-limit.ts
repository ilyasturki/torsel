import { showToast } from '#lib/client/toast.svelte.ts';
import { MAX_CELL } from '#lib/core/values.ts';
import { fields as words } from '#lib/i18n/fields.ts';

/** What the input now holds, or what it held before when that is longer than a cell takes. A longer one can still be cut down. */
export function typedIn(input: HTMLInputElement | HTMLTextAreaElement, before: string): string {
	if (input.value.length <= Math.max(MAX_CELL, before.length)) return input.value;
	input.value = before;
	showToast(words.tooLong(MAX_CELL));
	return before;
}
