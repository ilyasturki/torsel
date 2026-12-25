<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		bare = false,
		class: className = '',
		children
	}: { bare?: boolean; class?: string; children: Snippet } = $props();
</script>

<!-- A piece of the app lying on the fridge: its canvas, lit like the sheets around it. -->
<div class="site-window bg-raised text-ink {bare ? '' : 'cast'} {className}">
	{@render children()}
</div>
