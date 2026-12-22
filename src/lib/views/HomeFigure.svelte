<script lang="ts">
	import {
		affixes,
		formatDate,
		formatNumber,
		formatNearMonth,
		formatValue,
		signedChange
	} from '#lib/client/format.ts';
	import type { Figure } from '#lib/core/figure.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import { home as words } from '#lib/i18n/home.ts';

	let { figure }: { figure: Figure } = $props();

	const shownAs = (field: FieldDef): FieldDef =>
		field.type === 'formula' && field.result ? { ...field, type: field.result } : field;

	// A field named by its unit ("kcal", "kg") and given none says it beside its number.
	const UNIT = /^(k?cal|kj|mg|g|kg|lbs?|mm|cm|m|km|mi|ml|cl|l|min|h|bpm)$/iu;
	const unitName = (field: FieldDef): string =>
		field.type === 'number' && !field.unit && UNIT.test(field.name) ? field.name : '';

	/** A figure's number apart from its unit, which is set smaller. */
	function split(field: FieldDef, value: number, whole = false) {
		const as = shownAs(field);
		if (!['number', 'currency', 'percent'].includes(as.type)) {
			return { prefix: '', number: formatValue(as, value), suffix: '' };
		}
		const style =
			whole && as.type === 'currency'
				? {}
				: { decimals: as.decimals, grouping: as.grouping !== false };
		const own = affixes(as);
		return {
			...own,
			suffix: own.suffix || unitName(as),
			number: formatNumber(whole && as.type === 'currency' ? Math.round(value) : value, style)
		};
	}

	const big = $derived.by(() => {
		switch (figure.kind) {
			case 'day':
			case 'month':
				return split(figure.field, figure.total, true);
			case 'value':
				return split(figure.field, figure.value);
			case 'session':
				return { prefix: '', number: formatValue(figure.field, figure.name), suffix: '' };
			case 'rating':
				return {
					prefix: '',
					number: figure.value === null ? '' : formatValue(figure.field, figure.value),
					suffix: ''
				};
		}
	});

	const sub = $derived.by(() => {
		if (figure.kind === 'session') {
			const word = figure.sets ? words.sets : words.rows;
			return word(figure.count, formatNumber(figure.count));
		}
		if (figure.kind === 'rating') return formatValue(figure.titleField, figure.title);
		if (figure.kind === 'month') {
			return words.monthOf(figure.field.name, formatNearMonth(figure.month));
		}
		if (figure.kind !== 'value' || figure.change === null) return '';
		const { by, since } = figure.change;
		const places = shownAs(figure.field).decimals ?? 1;
		// Through toFixed first: 0.85 stored as 0.8499999 still rounds to 0.9.
		const shown = Math.round(Number((Math.abs(by) * 10 ** places).toFixed(6))) / 10 ** places;
		const change = signedChange(Math.sign(by) * shown, (size) =>
			formatValue(shownAs(figure.field), size)
		);
		return since === null ? words.over30(change) : words.since(change, formatDate(since));
	});

	const goal = $derived(
		figure.kind === 'day' && figure.goal !== null
			? {
					shown: [formatValue(shownAs(figure.field), figure.goal), unitName(shownAs(figure.field))]
						.join(' ')
						.trim(),
					total: formatValue(shownAs(figure.field), figure.total),
					scale: Math.max(figure.goal, figure.total)
				}
			: null
	);

	const SHADES = ['bg-ink', 'bg-ink-2', 'bg-ink-3'];
</script>

<span class="flex min-w-0 flex-col items-end @4xl:items-start">
	{#if big.number !== ''}
		<span class="max-w-full truncate whitespace-nowrap">
			{#if goal === null && big.prefix}<span class="text-sm text-ink-2">{big.prefix}</span>{/if}
			<span class="text-figure font-semibold tight">{big.number}</span>
			{#if goal !== null}
				<span class="text-sm text-ink-2">/ {goal.shown}</span>
			{:else if big.suffix}
				<span class="text-sm text-ink-2">{big.suffix}</span>
			{/if}
		</span>
	{/if}
	{#if goal !== null && figure.kind === 'day'}
		<span
			class="mt-1.5 flex h-1.5 w-28 gap-px overflow-hidden rounded-box bg-tint-2 @4xl:w-full"
			role="img"
			aria-label={words.outOf(goal.total, goal.shown)}
		>
			{#each figure.parts as part, at (at)}
				<span
					class="block {SHADES[at % SHADES.length]}"
					style="width: {(Math.max(0, part) / goal.scale) * 100}%"
				></span>
			{/each}
		</span>
	{:else if sub}
		<span class="max-w-full truncate text-sm text-ink-3">{sub}</span>
	{/if}
</span>
