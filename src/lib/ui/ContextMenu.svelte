<script lang="ts">
	import { backLayer } from '#lib/client/back.ts';
	import { ContextMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';

	import { popup } from './styles.ts';

	let {
		open = $bindable(false),
		label,
		disabled = false,
		target,
		children
	}: {
		open?: boolean;
		label?: string;
		disabled?: boolean;
		/** The region a right-click (or a long press) opens the menu on. */
		target: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();
</script>

<ContextMenu.Root bind:open>
	<ContextMenu.Trigger {disabled}>
		{#snippet child({ props })}
			{@render target(props)}
		{/snippet}
	</ContextMenu.Trigger>
	<ContextMenu.Portal>
		<ContextMenu.Content
			{@attach open ? backLayer(() => (open = false)) : undefined}
			aria-label={label}
			collisionPadding={8}
			class="{popup} pops flex min-w-48 flex-col"
		>
			{@render children()}
		</ContextMenu.Content>
	</ContextMenu.Portal>
</ContextMenu.Root>
