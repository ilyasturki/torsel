import { untrack } from 'svelte';

/** A rule editor's rows: the stored ones, and those still waiting for a value. */
export function drafts<T>(
	stored: () => T[],
	ready: (row: T) => boolean,
	save: (next: T[]) => void
): { readonly rows: T[]; set: (next: T[]) => void } {
	let rows = $state.raw<T[]>(untrack(stored));
	$effect.pre(() => {
		const next = stored();
		// A change from elsewhere (undo, sync) wins over what is half typed.
		untrack(() => {
			if (JSON.stringify(rows.filter(ready)) !== JSON.stringify(next)) rows = next;
		});
	});
	return {
		get rows() {
			return rows;
		},
		set(next: T[]) {
			rows = next;
			save(next.filter(ready));
		}
	};
}
