<script lang="ts">
	import { Popover } from 'bits-ui';
	import type { ComponentProps, Snippet } from 'svelte';

	import { backLayer } from '#lib/client/back.ts';

	let {
		open = $bindable(false),
		ref = $bindable(null),
		anchor = null,
		trigger,
		onOpenChange,
		onback,
		still = false,
		class: extra = '',
		children,
		...rest
	}: Omit<ComponentProps<typeof Popover.Content>, 'ref' | 'children' | 'customAnchor'> & {
		open?: boolean;
		ref?: HTMLElement | null;
		/** Without `trigger`, or in its place: the element it hangs from. */
		anchor?: HTMLElement | null;
		trigger?: Snippet<[Record<string, unknown>]>;
		onOpenChange?: (open: boolean) => void;
		/** What Back does while it is on screen, where closing is not just `open = false`. */
		onback?: () => void;
		/** No motion either way, for a list under a box being typed in. */
		still?: boolean;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<Popover.Root bind:open {onOpenChange}>
	{#if trigger}
		<Popover.Trigger>
			{#snippet child({ props })}
				{@render trigger(props)}
			{/snippet}
		</Popover.Trigger>
	{/if}
	<Popover.Portal>
		<Popover.Content
			{@attach open ? backLayer(() => (onback ? onback() : (open = false))) : undefined}
			bind:ref
			customAnchor={anchor}
			sideOffset={4}
			collisionPadding={8}
			class="rounded-panel bg-float shadow-float outline-none {still ? '' : 'pops'} {extra}"
			{...rest}
		>
			{@render children()}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
