<script lang="ts">
	import type { Snippet } from 'svelte';

	import Magnet from './landing/Magnet.svelte';

	let {
		narrow = false,
		class: className = '',
		children
	}: { narrow?: boolean; class?: string; children: Snippet } = $props();
</script>

<div class="relative w-full {narrow ? 'mx-auto max-w-3xl' : ''}">
	<Magnet class="absolute -top-7 left-1/2 w-16 -translate-x-1/2 rotate-3" />
	<article class="bg-raised px-5 pt-14 pb-8 text-ink cast lg:px-16 lg:py-14 {className}">
		{@render children()}
	</article>
</div>
