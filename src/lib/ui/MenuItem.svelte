<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';

	import Icon, { type IconName } from './Icon.svelte';
	import { menuItem } from './styles.ts';

	let {
		href,
		icon,
		shortcut,
		checked = false,
		disabled = false,
		onSelect,
		children
	}: {
		/** Where it leads: a real link, so it also opens in a new tab. */
		href?: string;
		icon?: IconName;
		shortcut?: string;
		checked?: boolean;
		disabled?: boolean;
		onSelect?: (event: Event) => void;
		children: Snippet;
	} = $props();
</script>

{#snippet inside()}
	{#if icon}<Icon name={icon} class="size-4 text-ink-3" />{/if}
	<span class="min-w-0 flex-1 truncate">{@render children()}</span>
	{#if shortcut}<kbd class="font-sans text-sm text-ink-3">{shortcut}</kbd>{/if}
	{#if checked}<Icon name="check" class="size-4 text-ink-3" />{/if}
{/snippet}

{#if href === undefined}
	<DropdownMenu.Item
		class={menuItem}
		aria-current={checked ? 'true' : undefined}
		{disabled}
		{onSelect}
	>
		{@render inside()}
	</DropdownMenu.Item>
{:else}
	<DropdownMenu.Item {disabled} {onSelect}>
		{#snippet child({ props })}
			<a {...props} {href} class={menuItem} aria-current={checked ? 'true' : undefined}>
				{@render inside()}
			</a>
		{/snippet}
	</DropdownMenu.Item>
{/if}
