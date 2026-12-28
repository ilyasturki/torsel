<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';

	import Icon, { type IconName } from './Icon.svelte';
	import { menuItem, popup } from './styles.ts';

	let {
		label,
		icon,
		hint,
		disabled = false,
		children
	}: {
		label: string;
		icon?: IconName;
		/** What is chosen inside, before the chevron. */
		hint?: string;
		disabled?: boolean;
		children: Snippet;
	} = $props();
</script>

<DropdownMenu.Sub>
	<DropdownMenu.SubTrigger class="{menuItem} data-[state=open]:bg-tint" {disabled}>
		{#if icon}<Icon name={icon} class="size-4 text-ink-3" />{/if}
		<span class="min-w-0 flex-1 truncate">{label}</span>
		{#if hint}<span class="text-sm text-ink-3">{hint}</span>{/if}
		<Icon name="chevron" class="size-3 text-ink-3" />
	</DropdownMenu.SubTrigger>
	<DropdownMenu.Portal>
		<!-- Opened by keyboard, it takes focus above the page before it is placed: an absolute one scrolls the page up there. -->
		<DropdownMenu.SubContent
			strategy="fixed"
			sideOffset={4}
			collisionPadding={8}
			class="{popup} pops flex min-w-48 flex-col"
		>
			{@render children()}
		</DropdownMenu.SubContent>
	</DropdownMenu.Portal>
</DropdownMenu.Sub>
