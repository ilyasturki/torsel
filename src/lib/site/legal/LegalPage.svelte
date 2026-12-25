<script lang="ts">
	import type { Snippet } from 'svelte';

	import Sheet from '../Sheet.svelte';
	import { LEGAL_UPDATED } from '../site.ts';

	let {
		title,
		updated,
		locale,
		children
	}: { title: string; updated: string; locale: string; children: Snippet } = $props();

	const date = $derived(
		new Date(`${LEGAL_UPDATED}T12:00:00Z`).toLocaleDateString(locale, {
			dateStyle: 'long',
			timeZone: 'UTC'
		})
	);
</script>

<Sheet narrow class="flex flex-col gap-8">
	<header class="flex max-w-prose flex-col gap-2">
		<h1 class="text-h2 leading-none font-semibold tighter lg:text-hero">{title}</h1>
		<p class="text-ink-3">{updated} {date}</p>
	</header>
	{@render children()}
</Sheet>
