<script lang="ts" module>
	export type Action = {
		label: string;
		icon: IconName;
		act: () => void;
		disabled?: boolean;
		/** Set off from what comes before it, in a menu. */
		apart?: boolean;
		/** It puts the cursor in a field of the page, which the closing panel would take back. */
		types?: boolean;
	};
</script>

<script lang="ts">
	import Dialog from './Dialog.svelte';
	import type { IconName } from './Icon.svelte';
	import { wide } from './media.svelte.ts';
	import Menu from './Menu.svelte';
	import MenuItem from './MenuItem.svelte';
	import MenuSeparator from './MenuSeparator.svelte';
	import Row from './Row.svelte';

	let {
		open = $bindable(false),
		anchor = null,
		title,
		actions
	}: {
		open?: boolean;
		anchor?: HTMLElement | null;
		title: string;
		actions: readonly Action[];
	} = $props();

	let handed = false;
	let waiting: (() => void) | undefined;

	function run(action: Action): void {
		handed = true;
		if (action.types) waiting = action.act;
		open = false;
		if (!action.types) action.act();
	}

	// An action may open a dialog of its own, which takes the focus the closing one would hand back.
	function closing(event: Event): void {
		if (handed) event.preventDefault();
		handed = false;
		waiting?.();
		waiting = undefined;
	}
</script>

{#if wide.current}
	<Menu bind:open {anchor} label={title} onCloseAutoFocus={closing}>
		{#each actions as action (action.label)}
			{#if action.apart}<MenuSeparator />{/if}
			<MenuItem icon={action.icon} disabled={action.disabled} onSelect={() => run(action)}>
				{action.label}
			</MenuItem>
		{/each}
	</Menu>
{:else}
	<Dialog bind:open {title} readFirst onCloseAutoFocus={closing}>
		<div class="-mx-4 flex flex-col">
			{#each actions as action (action.label)}
				<Row icon={action.icon} disabled={action.disabled} onclick={() => run(action)}>
					{action.label}
				</Row>
			{/each}
		</div>
	</Dialog>
{/if}
