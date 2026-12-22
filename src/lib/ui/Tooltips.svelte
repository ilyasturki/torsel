<script lang="ts">
	import { Tooltip } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<Tooltip.Provider delayDuration={500} disableHoverableContent>
	{@render children()}
</Tooltip.Provider>
