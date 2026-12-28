<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { fresh } from '#lib/client/assistant.svelte.ts';
	import { affixes, formatDate, formatMonth } from '#lib/client/format.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { listLayout, updateRow } from '#lib/core/actions.ts';
	import type { FieldDef, Rec, Value, ViewDef } from '#lib/core/model.ts';
	import { isDated, isNumeric } from '#lib/core/model.ts';
	import { ratingScale } from '#lib/core/values.ts';
	import { imagesOf } from '#lib/core/images.ts';
	import { table as tableWords } from '#lib/i18n/table.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import { swatch } from '#lib/ui/colors.ts';
	import Empty from '#lib/ui/Empty.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Rating from '#lib/ui/Rating.svelte';
	import { focus } from '#lib/ui/styles.ts';

	import CellValue from './CellValue.svelte';
	import { filteredRows, listKey, listSorted } from './grid.ts';
	import ImageCell from './ImageCell.svelte';
	import ImageThumb from './ImageThumb.svelte';
	import RowSheet from './RowSheet.svelte';
	import { formulaHits } from './rules.ts';

	let { tableId, view }: { tableId: string; view: ViewDef } = $props();

	const PAGE = 120;
	const BARE = new Set(['choice', 'check', 'rating']);

	let limit = $state(PAGE);
	let rowOpen = $state(false);
	let rowId = $state<string | null>(null);

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});

	const { group, title, show, cover } = $derived(listLayout(fields, view.config));

	// The middle shape of the covers, kept between a landscape 16:9 and a 2:3 poster: posters fill it, the rest sit inside.
	const coverRatio = $derived.by(() => {
		void app.version;
		if (cover === undefined) return 1.5;
		const ratios = app.ws
			.rows(tableId)
			.map((row) => imagesOf(row.data[cover.id])[0])
			.filter((image) => image !== undefined)
			.map((image) => image.h / image.w)
			.sort((a, b) => a - b);
		const middle = ratios[Math.floor(ratios.length / 2)] ?? 1.5;
		return Math.min(1.5, Math.max(9 / 16, middle));
	});

	let viewing = $state<{ row: string; field: FieldDef } | null>(null);
	const locked = $derived.by(() => {
		void app.version;
		return app.lockedFields(tableId);
	});
	const adds = $derived.by(() => {
		void app.version;
		return app.canAddRows(tableId);
	});
	const readOnly = $derived(app.readOnly);
	const checks = $derived(show.filter((field) => field.type === 'check'));
	const meta = $derived(show.filter((field) => field.type !== 'check'));

	const computed = $derived.by(() => {
		void app.version;
		return app.computed(tableId);
	});

	function valueOf(row: Rec, field: FieldDef): Value | undefined {
		return field.type === 'formula'
			? (computed.get(row.id)?.[field.id] ?? null)
			: row.data[field.id];
	}

	/** A number with no unit says nothing without its field's name. */
	function bare(field: FieldDef, value: Value | undefined): boolean {
		return (
			typeof value === 'number' &&
			(field.type === 'number' ||
				(field.type === 'formula' && (field.result ?? 'number') === 'number')) &&
			affixes({ ...field, type: 'number' }).suffix === ''
		);
	}

	function groupLabel(key: string): string {
		if (key === '') return group === undefined ? '' : words.noValue;
		if (isDated(group?.type ?? 'text'))
			return key.length === 7 ? formatMonth(key) : formatDate(key);
		if (group?.type === 'link') return app.ws.rowTitle(key);
		return key;
	}

	const groups = $derived.by(() => {
		void app.version;
		const shown = filteredRows(
			app.ws,
			tableId,
			view.config,
			computed,
			formulaHits((stored) => app.formulaPreview(tableId, stored))
		);
		const rows = listSorted(shown, group);

		const out = new Map<string, Rec[]>();
		for (const row of rows.slice(0, limit)) {
			const key = listKey(group, row);
			let list = out.get(key);
			if (list === undefined) {
				list = [];
				out.set(key, list);
			}
			list.push(row);
		}
		return { total: rows.length, entries: [...out] };
	});

	const order = $derived(groups.entries.flatMap(([, rows]) => rows.map((row) => row.id)));

	const colorOf = (field: FieldDef, name: string): string | null =>
		field.choices.find((choice) => choice.name === name)?.color ?? null;

	const blank = (value: Value | undefined): boolean =>
		value === null || value === undefined || value === '';

	function change(row: Rec, field: FieldDef, value: Value): void {
		applyWithUndo(updateRow(app.ws, row.id, { [field.id]: value }), tableWords.rowChanged);
	}

	function open(row: Rec): void {
		rowId = row.id;
		rowOpen = true;
	}

	const columns = $derived(
		[
			...checks.map(() => 'auto'),
			'minmax(0, 1fr)',
			...meta.map((field) =>
				field.type === 'rating' ? 'max-content' : 'minmax(4rem, max-content)'
			)
		].join(' ')
	);
	const lead = $derived(checks.length + 1);
</script>

{#snippet value(row: Rec, field: FieldDef)}
	{@const current = valueOf(row, field)}
	{#if field.type === 'choice' && !locked.has(field.id)}
		<Menu label={field.name}>
			{#snippet trigger(props)}
				<button
					{...props}
					type="button"
					class="inline-flex h-control max-w-full min-w-0 items-center rounded-box {focus} {blank(
						current
					)
						? 'px-1 text-sm text-ink-3 hover:text-ink'
						: ''}"
					aria-label="{field.name}: {blank(current) ? 'none' : current}"
				>
					{#if blank(current)}
						{wide.current ? '' : field.name}
					{:else}
						<Chip name={String(current)} color={colorOf(field, String(current))} />
					{/if}
				</button>
			{/snippet}
			{#each field.choices as choice (choice.name)}
				<MenuItem
					checked={current === choice.name}
					onSelect={() => change(row, field, choice.name)}
				>
					<span class="flex items-center gap-2">
						<span class="size-mark shrink-0 rounded-box" style={swatch(choice.color)}
						></span>{choice.name}
					</span>
				</MenuItem>
			{/each}
			{#if !blank(current)}
				<MenuItem onSelect={() => change(row, field, null)}>{words.none}</MenuItem>
			{/if}
		</Menu>
	{:else if field.type === 'rating' && !locked.has(field.id)}
		<Rating
			{...ratingScale(field)}
			size="sm"
			label={field.name}
			value={typeof current === 'number' ? current : null}
			onchange={(next) => change(row, field, next)}
		/>
	{:else if !blank(current)}
		<span class="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5">
			{#if !BARE.has(field.type) && (!wide.current || bare(field, current))}<span
					class="text-ink-3"
				>
					{field.name}
				</span>{/if}
			<span class="min-w-0 text-ink"><CellValue {field} value={current} /></span>
		</span>
	{/if}
{/snippet}

{#snippet checkboxes(row: Rec)}
	{#each checks as field (field.id)}
		<Checkbox
			aria-label={field.name}
			checked={valueOf(row, field) === true}
			disabled={locked.has(field.id)}
			onchange={() => change(row, field, valueOf(row, field) !== true)}
		/>
	{/each}
{/snippet}

{#snippet heading(row: Rec)}
	{#if title !== undefined && !blank(valueOf(row, title))}
		<CellValue field={title} value={valueOf(row, title)} />
	{:else}
		<span class="font-normal text-ink-3">{words.untitled}</span>
	{/if}
{/snippet}

{#snippet row_(row: Rec)}
	{@render checkboxes(row)}
	{#if readOnly}
		<span class="min-w-0 truncate py-1 font-medium {wide.current ? '' : 'flex-1 basis-48'}">
			{@render heading(row)}
		</span>
	{:else}
		<button
			type="button"
			class="min-w-0 truncate rounded-box py-1 text-left font-medium {focus} {wide.current
				? ''
				: 'flex-1 basis-48'}"
			onclick={() => open(row)}
		>
			{@render heading(row)}
		</button>
	{/if}
	{#if wide.current}
		{#each meta as field (field.id)}
			<span class="flex min-w-0 items-center {isNumeric(field.type) ? 'justify-end' : ''}">
				{@render value(row, field)}
			</span>
		{/each}
	{:else if meta.length > 0}
		<span class="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-3">
			{#each meta as field (field.id)}
				{@render value(row, field)}
			{/each}
		</span>
	{/if}
{/snippet}

{#snippet card(row: Rec, coverField: FieldDef)}
	{@const images = imagesOf(row.data[coverField.id])}
	<div class="flex min-w-0 flex-col gap-1.5" data-fresh={fresh.has(row.id) || undefined}>
		<button
			type="button"
			class="flex w-full overflow-hidden rounded-box bg-band {images.length > 0
				? 'cursor-zoom-in'
				: ''} {focus}"
			style="aspect-ratio: 1 / {coverRatio}"
			aria-label={images.length > 0 ? coverField.name : words.untitled}
			disabled={readOnly && images.length === 0}
			onclick={() => {
				if (images.length > 0) viewing = { row: row.id, field: coverField };
				else open(row);
			}}
		>
			{#if images.length > 0}
				<ImageThumb base={coverField.base} image={images[0]} fill />
			{/if}
		</button>
		{#if readOnly}
			<span class="min-w-0 truncate font-medium">{@render heading(row)}</span>
		{:else}
			<button
				type="button"
				class="min-w-0 truncate rounded-box text-left font-medium {focus}"
				onclick={() => open(row)}
			>
				{@render heading(row)}
			</button>
		{/if}
		{#if meta.length > 0 || checks.length > 0}
			<span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
				{@render checkboxes(row)}
				{#each meta as field (field.id)}
					{@render value(row, field)}
				{/each}
			</span>
		{/if}
	</div>
{/snippet}

{#if cover !== undefined}
	<div class="flex min-h-full flex-col pb-4">
		{#each groups.entries as [key, rows] (key)}
			{#if group !== undefined}
				<h2
					class="sticky top-0 z-10 flex h-row items-center gap-2 border-b border-rule bg-band px-4 text-sm font-medium text-ink-3"
				>
					{#if group.type === 'choice' && key !== ''}
						<Chip name={key} color={colorOf(group, key)} />
					{:else}
						{groupLabel(key)}
					{/if}
					<span class="text-ink-3 tabular-nums">{rows.length}</span>
				</h2>
			{/if}
			<div
				class="grid grid-cols-cards gap-x-4 gap-y-5 p-4 max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:p-3"
			>
				{#each rows as row (row.id)}
					{@render card(row, cover)}
				{/each}
			</div>
		{:else}
			<Empty text={words.noRows}>
				{#if adds}
					<Button variant="primary" onclick={() => (shell.newRow = true)}>{words.newRow}</Button>
				{/if}
			</Empty>
		{/each}
		{#if groups.total > limit}
			<div class="p-2">
				<Button variant="ghost" onclick={() => (limit += PAGE)}>{words.showMore}</Button>
			</div>
		{/if}
	</div>
{:else}
	<div
		class="pb-4 {wide.current ? 'grid gap-x-6' : 'flex min-h-full flex-col'}"
		style={wide.current ? `grid-template-columns: ${columns}` : undefined}
	>
		{#each groups.entries as [key, rows], at (key)}
			{#if group !== undefined || (at === 0 && wide.current && meta.length > 0)}
				<svelte:element
					this={group === undefined ? 'div' : 'h2'}
					class="sticky top-0 z-10 flex h-row items-center gap-2 border-b border-rule bg-band px-4 text-sm font-medium text-ink-3 {wide.current
						? 'col-span-full grid grid-cols-subgrid'
						: ''}"
				>
					<span class="flex min-w-0 items-center gap-2" style="grid-column: span {lead}">
						{#if group === undefined}
							<span></span>
						{:else if group.type === 'choice' && key !== ''}
							<Chip name={key} color={colorOf(group, key)} />
						{:else}
							{groupLabel(key)}
						{/if}
						{#if group !== undefined}<span class="text-ink-3 tabular-nums">{rows.length}</span>{/if}
					</span>
					{#if wide.current}
						{#each meta as field (field.id)}
							<span class="truncate text-ink-3 {isNumeric(field.type) ? 'text-right' : ''}">
								{field.name}
							</span>
						{/each}
					{/if}
				</svelte:element>
			{/if}
			{#each rows as row (row.id)}
				<div
					class="min-h-row items-center border-b border-rule px-4 transition-colors motion-slow {wide.current
						? 'col-span-full grid grid-cols-subgrid'
						: 'flex flex-wrap gap-x-4 gap-y-1 py-1.5'} {fresh.get(row.id) === 'written'
						? 'bg-tint-2'
						: 'hover:bg-tint'} {fresh.get(row.id) === 'added' ? 'animate-lit' : ''}"
					data-fresh={fresh.has(row.id) || undefined}
				>
					{@render row_(row)}
				</div>
			{/each}
		{:else}
			<div class="col-span-full">
				<Empty text={words.noRows}>
					{#if adds}
						<Button variant="primary" onclick={() => (shell.newRow = true)}>{words.newRow}</Button>
					{/if}
				</Empty>
			</div>
		{/each}

		{#if groups.total > limit}
			<div class="col-span-full p-2">
				<Button variant="ghost" onclick={() => (limit += PAGE)}>{words.showMore}</Button>
			</div>
		{/if}
	</div>
{/if}

{#if viewing !== null}
	<ImageCell {...viewing} edit={false} onclose={() => (viewing = null)} />
{/if}
<RowSheet bind:open={rowOpen} {tableId} {rowId} {order} />
