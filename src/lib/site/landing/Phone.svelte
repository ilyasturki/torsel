<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		class: className = '',
		status,
		children
	}: { class?: string; status?: Snippet; children: Snippet } = $props();
</script>

<div class="site-device relative shrink-0 cast {className}">
	<div class="site-screen flex h-full flex-col overflow-hidden bg-canvas pt-9 text-ink">
		{@render children()}
	</div>
	{#if status}
		<div class="absolute top-5 left-9 flex h-3.5 items-center gap-1.5 text-ink-3">
			{@render status()}
		</div>
	{/if}
	<i class="site-camera size-3.5 circle" aria-hidden="true"></i>
</div>
