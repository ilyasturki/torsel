<script lang="ts">
	import { tick, untrack } from 'svelte';

	import { hold } from '#lib/client/hold.ts';

	import { touch } from './media.svelte.ts';
	import { fieldFocus, fieldFill } from './styles.ts';

	let {
		tabs,
		current,
		label,
		onpick,
		onhold,
		ondropon,
		accepts,
		onmove,
		naming = null,
		onrename,
		onnamed,
		nameLabel,
		placeholder
	}: {
		tabs: readonly { id: string; name: string }[];
		current: string | undefined;
		label: string;
		onpick: (id: string) => void;
		onhold?: (id: string, node: HTMLElement) => void;
		/** What is dragged of this type can be dropped on a tab other than the current one. */
		accepts?: string;
		ondropon?: (id: string, data: string) => void;
		onmove?: (id: string, by: number) => void;
		/** The tab whose name is being typed; `''` is one not yet made, at the end. */
		naming?: string | null;
		onrename?: (id: string) => void;
		/** `null` when typing was given up. */
		onnamed?: (name: string | null) => void;
		nameLabel: string;
		placeholder: string;
	} = $props();

	const OWN = 'application/x-torsel-tab';

	let over = $state<string>();
	let list = $state<HTMLElement>();

	const takes = (event: DragEvent, id: string): boolean => {
		const types = event.dataTransfer?.types;
		if (types?.includes(OWN)) return onmove !== undefined;
		return accepts !== undefined && id !== current && types?.includes(accepts) === true;
	};

	function onkeydown(event: KeyboardEvent): void {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (by === undefined) return;
		const at = tabs.findIndex((tab) => tab.id === current) + by;
		const next = tabs[at];
		if (next === undefined) return;
		event.preventDefault();
		onpick(next.id);
		(list?.children[at] as HTMLElement | undefined)?.focus();
	}

	function drop(event: DragEvent, id: string): void {
		over = undefined;
		if (!takes(event, id)) return;
		event.preventDefault();
		const dragged = event.dataTransfer?.getData(OWN);
		if (!dragged) {
			ondropon?.(id, event.dataTransfer?.getData(accepts ?? '') ?? '');
			return;
		}
		const at = (of: string) => tabs.findIndex((tab) => tab.id === of);
		const by = at(id) - at(dragged);
		if (by !== 0 && at(dragged) >= 0) onmove?.(dragged, by);
	}

	async function typed(event: KeyboardEvent & { currentTarget: HTMLInputElement }): Promise<void> {
		if ((event.key !== 'Enter' && event.key !== 'Escape') || event.isComposing) return;
		event.preventDefault();
		event.stopPropagation();
		onnamed?.(event.key === 'Enter' ? event.currentTarget.value : null);
		await tick();
		list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
	}

	const fill = (name: string) => (node: HTMLInputElement) =>
		untrack(() => {
			node.value = name;
			node.focus();
			node.select();
		});

	// The row narrows as the header fills beside it: the current tab is followed.
	const shown = (node: HTMLElement) => {
		const show = () => node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		const sized = new ResizeObserver(show);
		sized.observe(node.parentElement ?? node);
		// A late font widens the names without resizing the row.
		void document.fonts.ready.then(show);
		return () => sized.disconnect();
	};
</script>

{#snippet field(name: string)}
	<input
		class="[field-sizing:content] h-control max-w-105 min-w-24 shrink-0 rounded-box px-2.5 text-title font-semibold max-sm:max-w-58 {fieldFill} {fieldFocus}"
		aria-label={nameLabel}
		{placeholder}
		maxlength="60"
		autocomplete="off"
		enterkeyhint="done"
		onkeydown={typed}
		onblur={(event) => onnamed?.(event.currentTarget.value)}
		{@attach fill(name)}
	/>
{/snippet}

<!-- On a phone the right end fades: the row scrolls. -->
<div
	bind:this={list}
	class="-ml-2.5 flex min-w-0 hide-scrollbar overflow-x-auto max-sm:mask-r-from-[calc(100%-1.5rem)] max-sm:pr-3.5"
	role="tablist"
	aria-label={label}
>
	{#each tabs as tab (tab.id)}
		{@const selected = tab.id === current}
		{#if tab.id === naming}
			{@render field(tab.name)}
		{:else}
			<button
				type="button"
				role="tab"
				aria-selected={selected}
				tabindex={selected ? 0 : -1}
				title={tab.name}
				class="h-control max-w-64 shrink-0 scroll-mx-6 rounded-box px-2.5 text-title transition-colors motion select-none hover:bg-tint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus {selected
					? 'font-semibold text-ink'
					: 'text-ink-3 hover:text-ink'} {over === tab.id ? 'bg-tint-2' : ''}"
				draggable={onmove !== undefined && !touch.current}
				onclick={(event) => {
					if (event.detail < 2) onpick(tab.id);
				}}
				ondblclick={() => onrename?.(tab.id)}
				{onkeydown}
				{@attach selected ? shown : undefined}
				{@attach onhold ? hold((node) => onhold(tab.id, node)) : undefined}
				ondragstart={(event) => event.dataTransfer?.setData(OWN, tab.id)}
				ondragover={(event) => {
					if (!takes(event, tab.id)) return;
					event.preventDefault();
					over = tab.id;
				}}
				ondragleave={() => (over = undefined)}
				ondrop={(event) => drop(event, tab.id)}
			>
				<!-- The bold width is kept, so that picking a tab moves none. -->
				<span
					class="block truncate after:invisible after:block after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-name)]"
					data-name={tab.name}
				>
					{tab.name}
				</span>
			</button>
		{/if}
	{/each}
	{#if naming === ''}
		{@render field('')}
	{/if}
</div>
