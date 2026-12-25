<script lang="ts">
	import { affixes, formatDate, formatNumber, formatValue } from '#lib/client/format.ts';
	import type { Figure } from '#lib/core/figure.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import { home as words } from '#lib/i18n/home.ts';

	let { figure, last, today }: { figure: Figure | null; last: string | null; today: string } =
		$props();

	const shownAs = (field: FieldDef): FieldDef =>
		field.type === 'formula' && field.result ? { ...field, type: field.result } : field;

	// A field named by its unit ("kcal", "kg") and given none says it beside its number.
	const UNIT = /^(k?cal|kj|mg|g|kg|lbs?|mm|cm|m|km|mi|ml|cl|l|min|h|bpm)$/iu;

	function said(field: FieldDef, value: number): string {
		const as = shownAs(field);
		const shown = formatValue(as, value);
		if (as.type !== 'number' || as.unit || !UNIT.test(as.name) || affixes(as).suffix !== '') {
			return shown;
		}
		return `${formatNumber(value, { decimals: as.decimals, grouping: as.grouping !== false })} ${as.name}`;
	}

	/** The field's name, where nothing else says what the number counts. */
	const name = $derived.by(() => {
		if (figure?.kind !== 'value' && figure?.kind !== 'day') return '';
		const as = shownAs(figure.field);
		return as.type === 'number' && !as.unit && !UNIT.test(as.name) && affixes(as).suffix === ''
			? as.name
			: '';
	});

	const text = $derived.by(() => {
		if (figure?.kind === 'value') return said(figure.field, figure.value);
		if (figure?.kind === 'day') {
			const total = said(figure.field, figure.total);
			return figure.goal === null ? total : `${total} / ${said(figure.field, figure.goal)}`;
		}
		if (last === null) return '';
		return last === today ? words.today : formatDate(last);
	});
</script>

<span class="flex max-w-1/2 shrink-0 gap-1 text-ink-3 tabular-nums">
	{#if name}<span class="truncate">{name}</span>{/if}
	<span class={name ? 'shrink-0' : 'truncate'}>{text}</span>
</span>
