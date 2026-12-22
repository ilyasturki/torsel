<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { checkbox } from './styles.ts';

	let {
		checked = $bindable(false),
		class: extra = '',
		children,
		...rest
	}: Omit<HTMLInputAttributes, 'type' | 'children'> & {
		/** The box's label; without one, the box alone, with a finger-sized area around it on touch. */
		children?: Snippet;
	} = $props();
</script>

<label
	class={children
		? `flex min-h-control items-center gap-2 ${extra}`
		: `inline-grid shrink-0 place-items-center pointer-coarse:-m-3.5 pointer-coarse:size-control ${extra}`}
>
	<input type="checkbox" class={checkbox} bind:checked {...rest} />
	{@render children?.()}
</label>
