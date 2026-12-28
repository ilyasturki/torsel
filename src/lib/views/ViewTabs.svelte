<script lang="ts">
	import { tick } from 'svelte';

	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { hold } from '#lib/client/hold.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { deleteRecords, updateRecord } from '#lib/core/actions.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { isUnnamed, names, viewName } from '#lib/i18n/names.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Drawer from '#lib/ui/Drawer.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { fieldFill, fieldFocus, focus } from '#lib/ui/styles.ts';

	import { viewNames } from './views.ts';

	let { tabs, current, owned }: { tabs: ViewDef[]; current: string | undefined; owned: boolean } =
		$props();

	let strip = $state<HTMLElement>();
	let mark = $state({ at: 0, width: 0 });
	let held = $state<ViewDef>();
	let holding = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	let renaming = $state<string>();
	let draft = $state('');

	const labels = $derived.by(() => {
		void app.version;
		return viewNames(tabs);
	});
	const nameOf = (id: string | undefined): string =>
		labels[tabs.findIndex((tab) => tab.id === id)] ?? '';

	const tabOf = (id: string | undefined): HTMLElement | undefined =>
		[...(strip?.querySelectorAll<HTMLElement>('[data-view]') ?? [])].find(
			(node) => node.dataset.view === id
		);

	$effect(() => {
		void labels;
		void renaming;
		const node = tabOf(current);
		if (strip === undefined || !node) {
			mark = { at: 0, width: 0 };
			return;
		}
		const measure = () => (mark = { at: node.offsetLeft, width: node.offsetWidth });
		measure();
		node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		observer.observe(strip);
		return () => observer.disconnect();
	});

	function menu(view: ViewDef, node: HTMLElement): void {
		if (!owned) return;
		held = view;
		anchor = node;
		holding = true;
	}

	function begin(): void {
		if (held === undefined) return;
		holding = false;
		draft = nameOf(held.id);
		renaming = held.id;
	}

	async function commit(view: ViewDef, refocus = false): Promise<void> {
		if (renaming !== view.id) return;
		renaming = undefined;
		const label = draft.trim();
		if (
			label !== nameOf(view.id) &&
			label !== viewName(view) &&
			(label !== '' || !isUnnamed(view))
		) {
			const name = label === '' ? names.views[view.type] : label;
			app.apply(updateRecord(app.ws, view.id, { name }), words.changed(name));
		}
		if (!refocus) return;
		await tick();
		tabOf(view.id)?.focus();
	}

	function remove(): void {
		if (held === undefined) return;
		holding = false;
		const label = words.deleted(nameOf(held.id));
		const group = app.apply(deleteRecords(app.ws, [held.id]), label);
		showToast(label, group?.id ?? null);
		if (held.id === current) void goto(tableUrl(held.table));
	}

	function onkeydown(event: KeyboardEvent): void {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (by === undefined) return;
		const next = tabs[tabs.findIndex((tab) => tab.id === current) + by];
		if (next === undefined) return;
		event.preventDefault();
		void goto(tableUrl(next.table, next.id), { reset: false });
		tabOf(next.id)?.focus();
	}

	function select(node: HTMLInputElement): void {
		// The menu hands focus back to the tab as it closes.
		setTimeout(() => {
			node.focus();
			node.select();
		});
	}
</script>

<div
	bind:this={strip}
	class="relative flex h-full min-w-0 hide-scrollbar gap-5 overflow-x-auto max-sm:gap-6 max-sm:px-gutter"
	role="tablist"
	aria-label={words.displays}
>
	{#each tabs as view, index (view.id)}
		{@const selected = view.id === current}
		{#if renaming === view.id}
			<Input
				bare
				{@attach select}
				class="field-sizing-content h-control max-w-60 shrink-0 self-center rounded-box px-1.5 font-medium {fieldFill} {fieldFocus}"
				aria-label={words.name}
				bind:value={draft}
				onblur={() => void commit(view)}
				onkeydown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						void commit(view, true);
					} else if (event.key === 'Escape') {
						event.preventDefault();
						event.stopPropagation();
						renaming = undefined;
					}
				}}
			/>
		{:else}
			<a
				href={tableUrl(view.table, view.id)}
				role="tab"
				aria-selected={selected}
				tabindex={selected || (current === undefined && index === 0) ? 0 : -1}
				data-view={view.id}
				class="flex max-w-40 shrink-0 items-center font-medium -outline-offset-2 transition-colors motion select-none [-webkit-touch-callout:none] max-sm:min-w-control max-sm:justify-center {focus} {selected
					? 'text-ink'
					: 'text-ink-3 hover:text-ink'}"
				ondblclick={(event) => menu(view, event.currentTarget)}
				{@attach hold((node) => menu(view, node))}
				{onkeydown}
			>
				<span class="truncate">{labels[index]}</span>
			</a>
		{/if}
	{/each}
	<i
		class="pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-accent transition-transform motion-slow"
		style="transform: translateX({mark.at}px) scaleX({mark.width})"
		aria-hidden="true"
	></i>
</div>

{#if wide.current}
	<Menu bind:open={holding} {anchor} label={words.optionsOf(nameOf(held?.id))}>
		<MenuItem icon="pencil" onSelect={begin}>{common.rename}</MenuItem>
		<MenuItem icon="x" onSelect={remove}>{common.delete}</MenuItem>
	</Menu>
{:else}
	<Drawer bind:open={holding} title={nameOf(held?.id)}>
		<div class="-mx-4">
			<Row icon="pencil" chevron={false} onclick={begin}>{common.rename}</Row>
			<Row icon="x" chevron={false} onclick={remove}>{common.delete}</Row>
		</div>
	</Drawer>
{/if}
