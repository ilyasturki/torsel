<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import {
		affixes,
		formatDate,
		formatMonthName,
		formatNumber,
		formatValue
	} from '#lib/client/format.ts';
	import { lastRow, shiftDay, tableFigure, type Figure } from '#lib/core/figure.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Chip from '#lib/ui/Chip.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import { cellText, cellValue } from './grid.ts';

	let { id, name, today }: { id: string; name: string; today: string } = $props();

	const CELLS = 4;

	const shownAs = (field: FieldDef): FieldDef =>
		field.type === 'formula' && field.result ? { ...field, type: field.result } : field;

	// A field named by its unit ("kcal", "kg") and given none says it beside its number.
	const UNIT = /^(k?cal|kj|mg|g|kg|lbs?|mm|cm|m|km|mi|ml|cl|l|min|h|bpm)$/iu;

	const unitless = (field: FieldDef): boolean => {
		const as = shownAs(field);
		return as.type === 'number' && !as.unit && affixes(as).suffix === '';
	};

	function said(field: FieldDef, value: number): string {
		const as = shownAs(field);
		if (!unitless(as) || !UNIT.test(as.name)) return formatValue(as, value);
		return `${formatNumber(value, { decimals: as.decimals, grouping: as.grouping !== false })} ${as.name}`;
	}

	/** The field's name, where nothing else says what the number counts. */
	const label = (field: FieldDef): string =>
		(unitless(field) && !UNIT.test(field.name)) || field.type === 'rating'
			? field.name.toLocaleLowerCase()
			: '';

	const dayWord = (day: string): string =>
		day === today ? words.today : day === shiftDay(today, -1) ? words.yesterday : formatDate(day);

	const counted = (count: number): string => words.rows(count, formatNumber(count));

	const figure: Figure | null = $derived.by(() => {
		void app.version;
		return tableFigure(app.ws, id, {
			chart: (config) => app.chart(id, config),
			kept: (config) => app.kept(id, config),
			computed: () => app.computed(id),
			today
		});
	});

	const last = $derived.by(() => {
		void app.version;
		return lastRow(app.ws, id, today);
	});

	const standing = $derived.by(
		(): { field: string; value: string; after: string; period: boolean } => {
			void app.version;
			const plain = (value: string, after = '', period = false) => ({
				field: '',
				value,
				after,
				period
			});
			// A rating is the last row's own, said with it: what stands is how many that month brought.
			if (figure === null || figure.kind === 'rating') {
				return figure !== null && last?.date !== undefined
					? plain(counted(last.inMonth), words.inMonth(formatMonthName(last.day)), true)
					: plain(counted(app.ws.rows(id).length));
			}
			if (figure.kind === 'session') return plain(String(figure.name), counted(figure.count));
			if (figure.kind === 'month') {
				return plain(
					said(figure.field, figure.total),
					words.inMonth(formatMonthName(figure.month)),
					true
				);
			}
			const field = label(shownAs(figure.field));
			if (figure.kind === 'value') {
				return { ...plain(said(figure.field, figure.value)), field };
			}
			const total = said(figure.field, figure.total);
			const value = figure.goal === null ? total : `${total} / ${said(figure.field, figure.goal)}`;
			return { ...plain(value, dayWord(figure.day), true), field };
		}
	);

	const cells = $derived.by(() => {
		void app.version;
		if (last === null) return [];
		const computed = app.computed(id);
		const found: { field: FieldDef; value: Value; text: string }[] = [];
		for (const field of app.ws.fields(id)) {
			if (found.length === CELLS) break;
			if (field.id === last.date?.id || field.type === 'image') continue;
			const value = cellValue(last.row, field, computed);
			if (value === null || value === undefined || value === '' || value === false) continue;
			const text =
				field.type === 'check'
					? field.name
					: typeof value === 'number' && unitless(shownAs(field))
						? said(field, value)
						: field.type === 'rating'
							? formatNumber(Number(value))
							: cellText(app.ws, field, value);
			if (text !== '' && text !== standing.value) found.push({ field, value, text });
		}
		return found;
	});

	const colorOf = (field: FieldDef, choice: string): string | null =>
		field.choices.find((each) => each.name === choice)?.color ?? null;
</script>

<!-- Wide, the period stands by the figure and the day in its column; narrow, one of the two. -->
{#snippet where()}
	<b class="font-semibold">{standing.value}</b>
	<span class="text-ink-3 max-sm:hidden">{standing.after}</span>
	<span class="text-ink-3 sm:hidden">
		{standing.period ? standing.after : last ? dayWord(last.day) : ''}
	</span>
{/snippet}

<span class="flex min-h-10 min-w-0 items-center gap-3 sm:grid sm:grid-cols-home sm:gap-4">
	<span class="flex min-w-0 flex-auto items-center gap-1.5" title={name}>
		<span class="truncate font-medium" data-home-name>{name}</span>
		{#if app.sharedOut.includes(id)}
			<Icon name="people" class="size-3.5 shrink-0 text-ink-3" />
		{/if}
	</span>
	{#if standing.field}
		<!-- Basis 0 and no `min-w-0`: it takes what the table's name leaves, and never less than the number. -->
		<span
			class="grid grid-cols-[minmax(0,max-content)_auto] gap-1 max-sm:grow-999 max-sm:basis-0 max-sm:grid-cols-[minmax(0,max-content)_max-content] max-sm:justify-end"
		>
			<span class="truncate text-ink-3">{standing.field}</span>
			<span class="truncate">{@render where()}</span>
		</span>
	{:else}
		<span class="min-w-0 truncate max-sm:max-w-2/3 max-sm:shrink-0">{@render where()}</span>
	{/if}
	<span class="truncate text-ink-3 max-sm:hidden">{last ? dayWord(last.day) : ''}</span>
	<span
		class="flex min-w-0 items-center gap-7 overflow-hidden mask-r-from-[calc(100%-2rem)] max-sm:hidden"
	>
		{#each cells as cell (cell.field.id)}
			<span class="flex max-w-64 shrink-0 items-center gap-1">
				{#if cell.field.type === 'choice'}
					<Chip name={cell.text} color={colorOf(cell.field, cell.text)} />
				{:else if cell.field.type === 'choices' && Array.isArray(cell.value)}
					{#each cell.value as choice, at (at)}
						<Chip name={String(choice)} color={colorOf(cell.field, String(choice))} />
					{/each}
				{:else}
					{#if typeof cell.value === 'number' && label(shownAs(cell.field))}
						<span class="text-ink-3">{label(shownAs(cell.field))}</span>
					{/if}
					<span class="truncate">{cell.text}</span>
				{/if}
			</span>
		{/each}
	</span>
</span>
