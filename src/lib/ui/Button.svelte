<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	import { focus, secondary } from './styles.ts';

	let {
		variant = 'secondary',
		class: extra = '',
		href,
		children,
		...rest
	}: HTMLButtonAttributes & {
		/** An address makes it a link that opens beside the app. */
		href?: string;
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
		children: Snippet;
	} = $props();

	const variants = {
		primary:
			'bg-accent text-on-accent hover:opacity-90 disabled:bg-tint-2 disabled:text-ink-3 aria-disabled:bg-tint-2 aria-disabled:text-ink-3 aria-disabled:hover:opacity-100',
		secondary: `${secondary} disabled:text-ink-3`,
		ghost: 'text-ink-3 hover:bg-tint hover:text-ink disabled:text-ink-3',
		danger: 'bg-(--d-red-bg) text-(--d-red-fg) hover:opacity-90'
	};

	const look = $derived(
		`inline-flex h-control items-center justify-center gap-2 rounded-box px-4 font-medium whitespace-nowrap transition-colors motion ${focus} ${variants[variant]} ${extra}`
	);
</script>

{#if href === undefined}
	<button type="button" class={look} {...rest}>
		{@render children()}
	</button>
{:else}
	<a {href} target="_blank" rel="noopener noreferrer" title={href} class={look}>
		{@render children()}
	</a>
{/if}
