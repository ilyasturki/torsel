<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { input } from './styles.ts';

	let {
		value = $bindable(),
		ref = $bindable(),
		bare = false,
		class: extra = '',
		oninput,
		...rest
	}: HTMLInputAttributes & {
		ref?: HTMLInputElement;
		/** No surface of its own: a grid cell, a wrapper that draws the field, a file picker. */
		bare?: boolean;
	} = $props();
</script>

<input
	bind:this={ref}
	{value}
	class={bare ? extra : `${input} ${extra}`}
	oninput={(event) => {
		if (event.currentTarget.type === 'file') return oninput?.(event);
		value = event.currentTarget.value;
		oninput?.(event);
		// A caller may have cut the text back in the box: what it holds is what stays.
		value = event.currentTarget.value;
	}}
	{...rest}
/>
