<script lang="ts">
	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { HOME, tableUrl } from '#lib/client/nav.ts';
	import { shell, startTable } from '#lib/client/shell.svelte.ts';
	import { shownSpace } from '#lib/client/space.svelte.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import { mergeProps } from '#lib/ui/props.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { focus } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	let {
		name,
		current,
		quiet = false,
		onrename
	}: {
		name: string;
		/** A table on screen lists its own space only, and answers no Ctrl P: that is the search's. */
		current: string | null;
		onrename?: () => void;
		/** No name to press: the list only answers Ctrl P. */
		quiet?: boolean;
	} = $props();

	// As in GridPicker: past this many tables a search earns the phone keyboard's space.
	const NO_KEYBOARD = 12;

	type Item = {
		key: string;
		label: string;
		count?: number;
		owner?: string;
		space?: string;
		out?: boolean;
		go: () => void;
	};

	let query = $state('');
	let active = $state(0);
	let list = $state<HTMLElement>();
	let picked = false;
	let before: Element | null = null;

	const space = $derived.by(() => {
		void app.version;
		const id = current === null ? undefined : app.ws.table(current)?.space;
		return id === undefined ? undefined : app.ws.base(id);
	});

	const tables = $derived.by(() => {
		void app.version;
		const first = space?.id ?? shownSpace();
		const bases = app.ws.everyBase().filter((base) => space === undefined || base.id === space.id);
		return [
			...bases.filter((base) => base.id === first),
			...bases.filter((base) => base.id !== first)
		].flatMap((base) =>
			app.ws.tables(base.id).map((table) => ({
				id: table.id,
				label: table.name,
				owner: base.role === null ? undefined : base.name,
				space: base.role === null && base.id !== first ? base.name : undefined,
				count: app.ws.rows(table.id).length
			}))
		);
	});

	const needle = $derived(query.trim().toLowerCase());

	const items = $derived<Item[]>([
		...tables
			.filter((table) => needle === '' || table.label.toLowerCase().includes(needle))
			.map((table) => ({
				key: table.id,
				label: table.label,
				count: table.count,
				owner: table.owner,
				space: table.space,
				out: app.sharedOut.includes(table.id),
				go: () => void goto(tableUrl(table.id))
			})),
		...(current === null
			? [
					{ key: 'all', label: shellWords.allTables, go: () => void goto(HOME) },
					{ key: 'new', label: words.newTable, go: () => startTable() }
				]
			: [])
	]);

	$effect(() => {
		void needle;
		active =
			needle === ''
				? Math.max(
						0,
						tables.findIndex((table) => table.id === current)
					)
				: 0;
	});

	$effect(() => {
		list?.children[active]?.scrollIntoView({ block: 'nearest' });
	});

	function pick(item: Item | undefined): void {
		picked = true;
		before = null;
		shell.switching = false;
		query = '';
		item?.go();
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			active = Math.min(items.length - 1, Math.max(0, active + step));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			pick(items.at(active));
		}
	}

	// Escape closes the list only, wherever the focus is: the Ask panel listens for it on the window too.
	function onwindowkey(event: KeyboardEvent): void {
		if (!shell.switching && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'p') {
			before = document.activeElement;
		}
		if (shell.switching && event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			shell.switching = false;
			const back = before;
			before = null;
			// Ctrl P from the grid goes back to the grid, as a palette would.
			if (back instanceof HTMLElement && back !== document.body) {
				requestAnimationFrame(() => {
					if (back.isConnected) back.focus({ preventScroll: true });
				});
			}
		}
	}
</script>

<svelte:window onkeydowncapture={onwindowkey} />

<Popover
	bind:open={shell.switching}
	onOpenChange={(open) => {
		if (!open) {
			query = '';
			before = null;
		}
	}}
	onback={() => (shell.switching = false)}
	side="bottom"
	align="start"
	onCloseAutoFocus={(event) => {
		// A pick moves on, often to a field that takes focus: only Escape returns to the name.
		if (picked) event.preventDefault();
		picked = false;
	}}
	class="z-40 flex w-72 max-w-full flex-col gap-1 p-1"
>
	{#snippet trigger(popover)}
		<Tooltip
			text={current === null ? words.jump : onrename && words.renameHint}
			shortcut={current === null ? keys('mod', 'p') : undefined}
			disabled={shell.switching}
		>
			{#snippet children(props)}
				<button
					{...mergeProps(props, popover)}
					ondblclick={onrename &&
						(() => {
							shell.switching = false;
							onrename();
						})}
					type="button"
					class={quiet
						? 'pointer-events-none sr-only'
						: `-mx-1.5 flex h-control min-w-0 items-center gap-1 rounded-box px-1.5 text-title font-semibold transition-colors motion hover:bg-tint aria-expanded:bg-tint ${focus}`}
					tabindex={quiet ? -1 : undefined}
					aria-hidden={quiet ? 'true' : undefined}
				>
					<span class="truncate">{name}</span>
					{#if current !== null && app.sharedOut.includes(current)}
						<Icon name="people" class="ml-0.5 size-3.5 shrink-0 text-ink-3" />
						<span class="sr-only">{shareWords.sharedOut}</span>
					{/if}
					<Icon name="chevron-down" class="size-4 shrink-0 text-ink-3" />
				</button>
			{/snippet}
		</Tooltip>
	{/snippet}
	{#if current === null}
		<Input
			{@attach (node: HTMLInputElement) => {
				// Keys typed right after Ctrl P land here, not wherever focus was before the list's own focus pass.
				node.focus();
			}}
			bind:value={query}
			role="combobox"
			aria-label={words.jump}
			aria-expanded="true"
			aria-autocomplete="list"
			aria-controls="table-switcher"
			aria-activedescendant="table-switcher-{active}"
			placeholder={words.jump}
			autocomplete="off"
			inputmode={tables.length <= NO_KEYBOARD ? 'none' : undefined}
			{onkeydown}
		/>
	{:else if space !== undefined}
		<p class="truncate px-2 py-1 text-sm text-ink-3">{space.name}</p>
	{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
	<div
		bind:this={list}
		id="table-switcher"
		role="listbox"
		aria-label={shellWords.tables}
		aria-activedescendant={current === null ? undefined : `table-switcher-${active}`}
		tabindex={current === null ? -1 : 0}
		class="flex max-h-80 flex-col overflow-y-auto outline-none"
		onmousedown={(event) => event.preventDefault()}
		onkeydown={current === null ? undefined : onkeydown}
	>
		{#each items as item, index (item.key)}
			<button
				type="button"
				id="table-switcher-{index}"
				role="option"
				aria-label={[
					item.label,
					item.space,
					item.owner !== undefined && shareWords.sharedBy(item.owner),
					item.out && shareWords.sharedOut
				]
					.filter(Boolean)
					.join(', ')}
				aria-selected={index === active}
				tabindex="-1"
				class="flex h-control w-full min-w-0 shrink-0 items-center gap-2 rounded-box px-2 text-left {index ===
				active
					? 'bg-tint-2'
					: 'hover:bg-tint'} {item.count === undefined ? 'text-ink-3' : ''} {item.key === 'all'
					? 'mt-1 border-t border-hair'
					: ''}"
				onclick={() => pick(item)}
			>
				<span class="flex size-4 shrink-0 items-center justify-center">
					{#if item.key === current}
						<Icon name="check" class="size-3.5" />
					{:else if item.key === 'new'}
						<Icon name="plus" class="size-3.5" />
					{/if}
				</span>
				<span class="min-w-0 flex-1 truncate">{item.label}</span>
				{#if item.owner !== undefined || item.space !== undefined}
					<span class="max-w-1/2 shrink-0 truncate text-sm text-ink-3">
						{item.owner ?? item.space}
					</span>
				{:else if item.count !== undefined}
					{#if item.out}<Icon name="people" class="size-3.5 shrink-0 text-ink-3" />{/if}
					<span class="shrink-0 text-sm text-ink-3">{item.count}</span>
				{/if}
			</button>
		{/each}
	</div>
</Popover>
