<script lang="ts" module>
	export type Action = {
		label: string;
		icon: IconName;
		act: () => void;
		disabled?: boolean;
	};
</script>

<script lang="ts">
	import Dialog from './Dialog.svelte';
	import type { IconName } from './Icon.svelte';
	import { wide } from './media.svelte.ts';
	import Menu from './Menu.svelte';
	import MenuItem from './MenuItem.svelte';
	import Row from './Row.svelte';

	/** What can be done with one thing: a menu on it at a desk, a sheet on a phone. */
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

	function run(action: Action): void {
		handed = true;
		open = false;
		action.act();
	}

	// An action may open a dialog of its own, which takes the focus the closing one would hand back.
	function closing(event: Event): void {
		if (handed) event.preventDefault();
		handed = false;
	}
</script>

{#if wide.current}
	<Menu bind:open {anchor} label={title} onCloseAutoFocus={closing}>
		{#each actions as action (action.label)}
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
