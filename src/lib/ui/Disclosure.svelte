<script lang="ts">
	import type { Snippet } from 'svelte';

	import { common } from '#lib/i18n/common.ts';

	import Button from './Button.svelte';
	import Icon from './Icon.svelte';

	let {
		label = common.more,
		open = $bindable(false),
		class: extra = '',
		children
	}: { label?: string; open?: boolean; class?: string; children: Snippet } = $props();
</script>

<Button
	variant="ghost"
	class="justify-start {extra}"
	aria-expanded={open}
	onclick={() => (open = !open)}
>
	<span class="flex-1 text-left">{label}</span>
	<Icon name="chevron-down" class="size-3.5 text-ink-3 {open ? 'rotate-180' : ''}" />
</Button>
{#if open}
	{@render children()}
{/if}
