<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { FieldDef, Rec } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import { menuItem } from '#lib/ui/styles.ts';

	import { cellText, cellValue, type Computed } from './grid.ts';
	import type { WideLayout } from './wide.ts';

	let {
		anchor,
		fields,
		rows,
		computed,
		layout,
		date,
		onpick,
		onclose
	}: {
		anchor: HTMLElement;
		fields: FieldDef[];
		rows: Rec[];
		computed: Computed;
		layout: WideLayout;
		/** The field said on a line per date, when it is. */
		date: FieldDef | undefined;
		onpick: (id: string) => void;
		onclose: () => void;
	} = $props();

	let query = $state('');
	let at = $state(0);
	let list = $state<HTMLElement>();

	const textOf = (row: Rec, field: FieldDef): string =>
		cellText(app.ws, field, cellValue(row, field, computed));

	function placeOf(field: FieldDef): string {
		if (layout.empty.includes(field.id)) return words.nothingInIt;
		if (layout.same.includes(field.id)) return words.sameEverywhere(textOf(rows[0], field));
		const fold = layout.folds.find((item) => item.members.includes(field.id));
		if (fold === undefined) return '';
		if (fold.lead === date?.id) return words.onDateLines;
		const heads = fields.filter((other) => (fold.pair ?? [fold.lead]).includes(other.id));
		return heads.includes(field) ? '' : words.under(heads.map((head) => head.name).join(' × '));
	}

	const found = $derived.by(() => {
		const text = query.trim().toLocaleLowerCase();
		const list = fields.map((field) => ({ field, note: placeOf(field) }));
		if (text === '') return list;
		const named = list.filter(({ field }) => field.name.toLocaleLowerCase().includes(text));
		const holding = list.flatMap(({ field }) => {
			if (field.name.toLocaleLowerCase().includes(text)) return [];
			for (const row of rows) {
				const value = textOf(row, field);
				if (value.toLocaleLowerCase().includes(text)) return [{ field, note: value }];
			}
			return [];
		});
		return [...named, ...holding];
	});

	function pick(field: FieldDef): void {
		onclose();
		onpick(field.id);
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			at = Math.max(0, Math.min(found.length - 1, at + step));
			list?.children[at]?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter' && found[at] !== undefined) {
			event.preventDefault();
			pick(found[at].field);
		}
	}
</script>

<Popover
	bind:open={() => true, (open) => !open && onclose()}
	{anchor}
	align="end"
	aria-label={words.findColumn}
	class="flex max-h-(--bits-popover-content-available-height) w-80 flex-col p-1"
>
	<Input
		class="shrink-0"
		type="search"
		role="combobox"
		aria-expanded="true"
		aria-controls="found-columns"
		aria-activedescendant={found[at] === undefined ? undefined : `found-${found[at].field.id}`}
		aria-label={words.findColumn}
		placeholder={words.whichColumn}
		autocomplete="off"
		spellcheck="false"
		bind:value={query}
		oninput={() => (at = 0)}
		{onkeydown}
	/>
	<div
		bind:this={list}
		id="found-columns"
		role="listbox"
		aria-label={words.findColumn}
		class="mt-1 max-h-96 min-h-0 overflow-y-auto"
	>
		{#each found as { field, note }, index (field.id)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				id="found-{field.id}"
				role="option"
				tabindex={-1}
				aria-selected={index === at}
				data-highlighted={index === at ? '' : undefined}
				class={menuItem}
				onpointermove={() => (at = index)}
				onclick={() => pick(field)}
			>
				<Icon name={fieldIcon(field.type)} class="size-4 shrink-0 text-ink-3" />
				<span class="max-w-3/5 shrink-0 truncate">{field.name}</span>
				<span class="ml-auto min-w-0 truncate text-sm text-ink-3">{note}</span>
			</div>
		{:else}
			<p class="px-3 py-2 text-ink-3">{words.noMatch}</p>
		{/each}
	</div>
</Popover>
