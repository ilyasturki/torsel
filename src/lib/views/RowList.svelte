<script lang="ts">
	import { page } from '$app/state';
	import { tick as rendered, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { fresh } from '#lib/client/assistant.svelte.ts';
	import type { Paint, Total } from '#lib/core/conditions.ts';
	import { imagesOf } from '#lib/core/images.ts';
	import type { FieldDef, Rec, Value } from '#lib/core/model.ts';
	import { isDated } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import type { Snippet } from 'svelte';

	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import { rowTint, scaleStep } from '#lib/ui/colors.ts';
	import Empty from '#lib/ui/Empty.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { swiped } from '#lib/ui/swipe.ts';

	import CellValue from './CellValue.svelte';
	import { cellText, cellValue, groupLook, type Computed, type RowGroup } from './grid.ts';
	import ImageThumb from './ImageThumb.svelte';
	import { rowLook } from './row-look.ts';

	export type Section = { group: RowGroup | null; day?: Rec; folded: boolean; rows: Rec[] };

	let {
		fields,
		all,
		sections,
		groupField,
		paints,
		totals,
		totalled,
		subtotals,
		computed,
		needle = $bindable(''),
		searching,
		filtered,
		onunfilter,
		ticks,
		unsaid,
		above,
		dayhead,
		pairOf,
		picked,
		onpick,
		oncheck,
		onopen,
		onremove,
		onmenu,
		ontoggle,
		onfield
	}: {
		/** The fields the view shows. */
		fields: FieldDef[];
		/** Every row of the table: what a row's line is chosen from, and whether there is any. */
		all: Rec[];
		sections: Section[];
		groupField: FieldDef | undefined;
		paints: Map<string, Paint> | null;
		totals: Map<string, string>;
		totalled: Partial<Record<string, Total>>;
		subtotals: Map<string, string>[] | null;
		computed: Computed;
		needle?: string;
		/** The find bar is up and holds the search. */
		searching: boolean;
		filtered: boolean;
		onunfilter: () => void;
		/** The checkboxes a row is ticked by without opening it. */
		ticks: FieldDef[];
		/** The fields said once above the list or on a date's line: no row repeats them. */
		unsaid: Set<string>;
		above: Snippet;
		dayhead: Snippet<[Rec]>;
		/** « 44 × 4 = 176 », where the table has a product to say. */
		pairOf: ((row: Rec) => { factors: string; total: string } | null) | null;
		/** The rows ticked to be compared, while they are being ticked. */
		picked: string[] | null;
		onpick: (rowId: string) => void;
		oncheck: (rowId: string, field: FieldDef) => void;
		onopen: (rowId: string) => void;
		onremove?: (rowId: string) => void;
		onmenu: (rowId: string) => void;
		ontoggle: (key: string) => void;
		/** Left out where a column has no menu. */
		onfield?: (fieldId: string) => void;
	} = $props();

	// Only the rows around the screen are in the page: 10,000 of them stay as quick as 100.
	const SPAN = 100;
	const STEP = 20;
	// A product at the end of the line leaves room for two values under the name.
	const BESIDE_PAIR = 2;
	const SHORT = new Set(['currency', 'percent', 'duration', 'choice']);
	// Only words give way when a line is short of room: a figure or a tag cut in two says nothing.
	const WORDS = new Set(['text', 'link', 'choices', 'formula']);
	let skipped = $state(0);
	// Every row of a list is as tall as the next: what is left out keeps its room.
	let rowHeight = $state(64);
	let list = $state<HTMLElement>();

	const look = $derived(
		rowLook(
			fields.filter((field) => !unsaid.has(field.id)),
			all,
			computed
		)
	);

	const listed = (): Rec[] => sections.flatMap((section) => (section.folded ? [] : section.rows));
	const start = $derived(Math.max(0, Math.min(skipped, listed().length - SPAN)));

	const shown = $derived.by(() => {
		let skip = start;
		let left = SPAN;
		return sections.map((section) => {
			const open = section.folded ? [] : section.rows;
			const before = Math.min(open.length, skip);
			const rows = open.slice(before, before + left);
			skip -= before;
			left -= rows.length;
			const after = open.length - before - rows.length;
			return { ...section, rows, before, after, count: section.rows.length };
		});
	});
	const empty = $derived(sections.every((section) => section.rows.length === 0));

	const tall = (rows: number): string => `${rows * rowHeight}px`;

	const around = (index: number): number =>
		Math.max(0, Math.floor((index - SPAN * 0.4) / STEP) * STEP);

	$effect(() => {
		const id = [...fresh.keys()][0];
		if (id === undefined) return;
		untrack(() => {
			const at = listed().findIndex((row) => row.id === id);
			if (at >= 0 && (at < start || at >= start + SPAN)) skipped = around(at);
		});
		void rendered().then(() => {
			const added = [...(list?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
			added.find((line) => line.dataset.row === id)?.scrollIntoView({ block: 'nearest' });
		});
	});

	function onscroll(): void {
		const line = list?.querySelector<HTMLElement>('[data-row]');
		if (list === undefined || line === null || line === undefined) return;
		rowHeight = line.offsetHeight;
		// A date's line wraps when it says much: no one of them stands for the others.
		const heads = [...list.querySelectorAll('h2')];
		const head = heads.reduce((sum, item) => sum + item.offsetHeight, 0) / (heads.length || 1);
		let y = list.scrollTop;
		let index = 0;
		for (const section of sections) {
			if (section.group !== null || section.day !== undefined) y -= head;
			const count = section.folded ? 0 : section.rows.length;
			if (y < count * rowHeight) {
				index += Math.max(0, Math.floor(y / rowHeight));
				break;
			}
			y -= count * rowHeight;
			index += count;
		}
		skipped = around(index);
	}

	const blank = (value: Value | undefined): boolean =>
		value === null || value === undefined || value === '' || value === false;

	const valueOf = (row: Rec, field: FieldDef): Value | undefined => cellValue(row, field, computed);

	// A figure names itself only with its unit; a date and a word need no name.
	const named = (field: FieldDef): boolean =>
		field.type === 'number' || field.type === 'rating' || field.type === 'formula';

	// A short value on its own sits beside the name; a longer one gets the line under it.
	const alone = $derived(
		look.values.length === 1 &&
			(isDated(look.values[0].type) || named(look.values[0]) || SHORT.has(look.values[0].type))
	);

	function paint(row: Rec, field: FieldDef): string | undefined {
		const scale = paints?.get(row.id)?.scales.get(field.id);
		return scale === undefined ? undefined : scaleStep(scale.color, scale.step);
	}

	function tint(row: Rec): string | undefined {
		const color = paints?.get(row.id)?.color;
		return color === null || color === undefined ? undefined : rowTint(color);
	}

	const figureName = (id: string): string => {
		const total = totalled[id];
		const field = fields.find((item) => item.id === id);
		return total === undefined || field === undefined
			? ''
			: ruleWords.total(ruleWords.totals[total], field.name);
	};
</script>

{#snippet amount(id: string, figure: string)}
	<span class="text-ink-3">{figureName(id)}</span>
	<span class="tabular-nums">{figure}</span>
{/snippet}

{#snippet value(row: Rec, field: FieldDef)}
	<span
		class="flex items-center gap-1 rounded-box {WORDS.has(field.type) ? 'min-w-0' : 'shrink-0'}"
		style={paint(row, field)}
	>
		{#if field.type === 'check'}
			<Icon name="check" class="size-3.5" />{field.name}
		{:else}
			{#if named(field)}<span>{field.name}</span>{/if}
			<span class="min-w-0 truncate text-ink">
				<CellValue {field} value={valueOf(row, field)} />
			</span>
		{/if}
	</span>
{/snippet}

{#snippet tick(row: Rec, field: FieldDef, labelled: boolean)}
	{#if labelled}
		<Checkbox checked={row.data[field.id] === true} onchange={() => oncheck(row.id, field)}>
			{field.name}
		</Checkbox>
	{:else}
		<Checkbox
			aria-label={field.name}
			checked={row.data[field.id] === true}
			onchange={() => oncheck(row.id, field)}
		/>
	{/if}
{/snippet}

{#snippet line(row: Rec)}
	{@const title = look.title}
	{@const written = look.values
		.filter((field) => !ticks.includes(field) && !blank(valueOf(row, field)))
		.slice(0, pairOf === null ? undefined : BESIDE_PAIR)}
	{@const picture = look.pictures
		.map((field) => ({ field, image: imagesOf(row.data[field.id])[0] }))
		.find((found) => found.image !== undefined)}
	{@const heading = title === undefined ? '' : cellText(app.ws, title, valueOf(row, title) ?? null)}
	{#snippet opener()}
		<Row
			tall
			onclick={() => (picked === null ? onopen(row.id) : onpick(row.id))}
			oncontextmenu={(event) => {
				event.preventDefault();
				onmenu(row.id);
			}}
		>
			<span class="block truncate {heading === '' ? 'text-ink-3' : ''}">
				{heading === '' ? viewWords.untitled : heading}
			</span>
			{#if !alone && written.length > 0}
				<span class="flex min-w-0 items-center gap-3 overflow-hidden text-sm text-ink-3">
					{#each written as field (field.id)}
						{@render value(row, field)}
					{/each}
				</span>
			{/if}
			{#snippet end()}
				{@const said = pairOf?.(row) ?? null}
				{#if said !== null}
					<span class="shrink-0 tabular-nums">
						{said.factors} <span class="text-ink-3">= {said.total}</span>
					</span>
				{/if}
				{#if alone && written.length === 1}
					<span class="max-w-1/2 shrink-0 truncate" style={paint(row, written[0])}>
						<CellValue field={written[0]} value={valueOf(row, written[0])} />
					</span>
				{/if}
				{#if picture?.image !== undefined}
					<span class="size-10 shrink-0">
						<ImageThumb base={picture.field.base} image={picture.image} fill />
					</span>
				{/if}
			{/snippet}
		</Row>
	{/snippet}
	<div
		{@attach swiped(picked === null && onremove ? () => onremove(row.id) : undefined)}
		data-row={row.id}
		data-fresh={fresh.has(row.id) || undefined}
		class={fresh.get(row.id) === 'added' ? 'animate-lit' : ''}
		style={tint(row)}
	>
		{#if picked !== null}
			<div class="flex items-center {picked.includes(row.id) ? 'bg-selected' : ''}">
				<div class="min-w-0 flex-1">{@render opener()}</div>
				<span class="grid shrink-0 place-items-center pr-4">
					<Checkbox
						aria-label={words.tickRow(heading)}
						checked={picked.includes(row.id)}
						onchange={() => onpick(row.id)}
					/>
				</span>
			</div>
		{:else if ticks.length === 1}
			<div class="flex items-center">
				<div class="min-w-0 flex-1">{@render opener()}</div>
				<span class="grid shrink-0 place-items-center pr-4">
					{@render tick(row, ticks[0], false)}
				</span>
			</div>
		{:else}
			{@render opener()}
			{#if ticks.length > 1}
				<div class="flex flex-wrap gap-x-4 px-4">
					{#each ticks as field (field.id)}
						{@render tick(row, field, true)}
					{/each}
				</div>
			{/if}
		{/if}
	</div>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col">
	<!-- The app searches from its header: only a published page needs a box here. -->
	{#if !searching && all.length > 0 && !page.route.id?.startsWith('/app')}
		<div class="flex shrink-0 items-center gap-1 border-b border-rule px-4 py-2">
			<Input
				class="min-w-0 flex-1"
				type="search"
				enterkeyhint="search"
				aria-label={words.find}
				placeholder={words.find}
				autocomplete="off"
				spellcheck="false"
				bind:value={needle}
			/>
		</div>
	{/if}

	<div bind:this={list} class="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]" {onscroll}>
		{@render above()}
		{#each shown as section, at (section.group?.key ?? section.day?.id ?? '')}
			{#if section.day !== undefined && section.count > 0}
				<h2
					class="sticky top-0 z-10 flex min-h-control flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule bg-band px-4 py-2 text-sm font-normal"
				>
					{@render dayhead(section.day)}
				</h2>
			{/if}
			{#if section.group !== null && groupField !== undefined && section.count > 0}
				{@const group = section.group}
				<h2 class="sticky top-0 z-10 border-b border-rule bg-band">
					<Button
						variant="ghost"
						class="w-full justify-start! gap-2"
						aria-expanded={!section.folded}
						onclick={() => ontoggle(group.key)}
					>
						<Icon name="chevron" class="size-3 {section.folded ? '' : 'rotate-90'}" />
						{#if group.value === null}
							<span class="truncate">{viewWords.noValue}</span>
						{:else if isDated(groupField.type)}
							<span class="truncate">{cellText(app.ws, groupField, group.value)}</span>
						{:else if groupField.type === 'choice'}
							<Chip
								name={String(group.value)}
								color={groupField.choices.find((choice) => choice.name === group.value)?.color ??
									null}
							/>
						{:else}
							<span class="truncate">
								<CellValue field={groupLook(groupField)} value={group.value} />
							</span>
						{/if}
						<span class="text-ink-3 tabular-nums">{section.count}</span>
						<span class="ml-auto flex min-w-0 gap-3 overflow-hidden text-sm font-normal text-ink-3">
							{#each subtotals?.[at] ?? [] as [id, figure] (id)}
								<span class="truncate">
									{figureName(id)} <span class="text-ink">{figure}</span>
								</span>
							{/each}
						</span>
					</Button>
				</h2>
			{/if}
			<div style:height={tall(section.before)}></div>
			{#each section.rows as row (row.id)}
				{@render line(row)}
			{/each}
			<div style:height={tall(section.after)}></div>
		{/each}
		{#if empty && all.length > 0}
			{#if filtered && needle.trim() === ''}
				<Empty text={words.noRows}>
					<Button onclick={onunfilter}>{words.stopFiltering}</Button>
				</Empty>
			{:else}
				<Empty text={words.noMatch} />
			{/if}
		{/if}
	</div>

	{#if totals.size > 0 && !picked?.length}
		<div
			class="flex shrink-0 gap-x-2 overflow-x-auto border-t border-rule-strong bg-band px-1 whitespace-nowrap *:shrink-0"
			data-foot
		>
			{#each totals as [id, figure] (id)}
				{#if onfield}
					<Button variant="ghost" onclick={() => onfield(id)}>{@render amount(id, figure)}</Button>
				{:else}
					<span class="flex h-control items-center gap-1.5 px-3">{@render amount(id, figure)}</span>
				{/if}
			{/each}
		</div>
	{/if}
</div>
