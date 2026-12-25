<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	import { focus, secondary } from './styles.ts';

	let {
		variant = 'secondary',
		class: extra = '',
		children,
		...rest
	}: HTMLButtonAttributes & {
		variant?: 'primary' | 'secondary' | 'ghost';
		children: Snippet;
	} = $props();

	const variants = {
		primary:
			'bg-accent text-on-accent hover:opacity-90 disabled:bg-tint-2 disabled:text-ink-3 aria-disabled:bg-tint-2 aria-disabled:text-ink-3 aria-disabled:hover:opacity-100',
		secondary: `${secondary} disabled:text-ink-3`,
		ghost: 'text-ink-3 hover:bg-tint hover:text-ink disabled:text-ink-3'
	};
</script>

<button
	type="button"
	class="inline-flex h-control items-center justify-center gap-2 rounded-box px-4 font-medium whitespace-nowrap transition-colors motion {focus} {variants[
		variant
	]} {extra}"
	{...rest}
>
	{@render children()}
</button>
