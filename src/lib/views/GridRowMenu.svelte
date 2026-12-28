<script lang="ts">
	import { grid as words } from '#lib/i18n/grid.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import MenuSeparator from '#lib/ui/MenuSeparator.svelte';

	let {
		open = $bindable(false),
		anchor,
		rows,
		cells,
		fixed = false,
		maps = null,
		keep = null,
		onopen,
		oninsert,
		onduplicate,
		ondelete,
		oncopy,
		ontick,
		onCloseAutoFocus
	}: {
		open?: boolean;
		anchor: HTMLElement | null;
		rows: number;
		cells: number;
		/** The rows come from a source: none is added or deleted here. */
		fixed?: boolean;
		/** Where the one row is on Google Maps. */
		maps?: string | null;
		/** Keeps the rows that hold what the pressed cell holds. */
		keep?: { value: string; run: () => void } | null;
		onopen: () => void;
		oninsert: (below: boolean) => void;
		onduplicate: () => void;
		ondelete: () => void;
		oncopy: () => void;
		/** Ticks the rows; on a phone, starts ticking. */
		ontick: () => void;
		onCloseAutoFocus?: (event: Event) => void;
	} = $props();

	const remove = $derived(words.deleteRows(rows));
	const copy = $derived(words.copyCells(cells));

	function openMaps(): void {
		if (maps !== null) window.open(maps, '_blank', 'noopener');
	}

	function run(action: () => void): void {
		open = false;
		action();
	}
</script>

{#if wide.current}
	<Menu bind:open {anchor} label={words.row} {onCloseAutoFocus}>
		{#if keep !== null}
			<MenuItem icon="filter" onSelect={keep.run}>{words.keep(keep.value)}</MenuItem>
			<MenuSeparator />
		{/if}
		{#if rows === 1}<MenuItem icon="open" onSelect={onopen}>{words.openRow}</MenuItem>{/if}
		{#if maps !== null}<MenuItem icon="link" onSelect={openMaps}>{words.openMaps}</MenuItem>{/if}
		<MenuItem icon="check" onSelect={ontick}>{words.tickRows(rows)}</MenuItem>
		{#if !fixed}
			<MenuItem icon="arrow-up" onSelect={() => oninsert(false)}>{words.insertAbove}</MenuItem>
			<MenuItem icon="arrow-down" onSelect={() => oninsert(true)}>{words.insertBelow}</MenuItem>
		{/if}
		<MenuItem icon="copy" shortcut={keys('mod', 'c')} onSelect={oncopy}>{copy}</MenuItem>
		{#if !fixed}
			<MenuItem icon="plus" onSelect={onduplicate}>{words.duplicateRows(rows)}</MenuItem>
		{/if}
		{#if !fixed}
			<MenuSeparator />
			<MenuItem icon="x" onSelect={ondelete}>{remove}</MenuItem>
		{/if}
	</Menu>
{:else}
	<Dialog bind:open title={words.rows(rows)} {onCloseAutoFocus}>
		<div class="-mx-2 flex flex-col items-stretch">
			{#if maps !== null}
				<Button
					variant="ghost"
					class="justify-start"
					onclick={() => {
						openMaps();
						open = false;
					}}
				>
					{words.openMaps}
				</Button>
			{/if}
			<Button variant="ghost" class="justify-start" onclick={() => run(ontick)}>
				{words.tickToCompare}
			</Button>
			{#if !fixed}
				<Button variant="ghost" class="justify-start" onclick={() => run(() => oninsert(false))}>
					{words.insertAbove}
				</Button>
				<Button variant="ghost" class="justify-start" onclick={() => run(() => oninsert(true))}>
					{words.insertBelow}
				</Button>
			{/if}
			<Button variant="ghost" class="justify-start" onclick={() => run(oncopy)}>{copy}</Button>
			{#if !fixed}
				<Button variant="ghost" class="justify-start" onclick={() => run(onduplicate)}>
					{words.duplicateRows(rows)}
				</Button>
			{/if}
			{#if !fixed}
				<Button variant="ghost" class="justify-start" onclick={() => run(ondelete)}>
					{remove}
				</Button>
			{/if}
		</div>
	</Dialog>
{/if}
