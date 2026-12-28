<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		name,
		tall = false,
		value,
		children
	}: {
		name: string;
		/** What it holds is a block: beside the name on a computer, under it on a phone. */
		tall?: boolean;
		value?: Snippet;
		children: Snippet;
	} = $props();

	const title = 'min-w-0 wrap-break-word font-medium sm:w-2/5 sm:max-w-md sm:shrink-0';
</script>

{#if tall}
	<section
		aria-label={name}
		class="flex flex-col gap-2 border-b border-rule px-gutter py-3 sm:flex-row sm:gap-4"
	>
		<h2 class="{title} sm:py-1.5">{name}</h2>
		<div class="min-w-0 flex-1">{@render children()}</div>
	</section>
{:else}
	<div class="flex min-h-18 items-center gap-4 border-b border-rule px-gutter py-2 sm:min-h-16">
		<div class="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-4">
			<h2 class={title}>{name}</h2>
			{#if value}<div class="min-w-0 truncate text-ink-3">{@render value()}</div>{/if}
		</div>
		<div class="shrink-0">{@render children()}</div>
	</div>
{/if}
