<script lang="ts">
	import { Portal } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let { disabled, children }: { disabled: boolean; children: Snippet } = $props();
</script>

<Portal {disabled}>{@render children()}</Portal>
