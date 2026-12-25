<script lang="ts">
	import { affixes, formatDate, formatNumber, formatValue } from '#lib/client/format.ts';
	import type { Figure } from '#lib/core/figure.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import { home as words } from '#lib/i18n/home.ts';

	/** A table's row on the home says its last value, or else the day it was last written in. */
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

	const text = $derived.by(() => {
		if (figure?.kind === 'value') return said(figure.field, figure.value);
		if (figure?.kind === 'day') {
			const total = said(figure.field, figure.total);
			return figure.goal === null
				? total
				: words.outOf(
						formatValue(shownAs(figure.field), figure.total),
						said(figure.field, figure.goal)
					);
		}
		if (last === null) return '';
		return last === today ? words.today : formatDate(last);
	});
</script>

<span class="max-w-1/2 shrink-0 truncate text-ink-3 tabular-nums">{text}</span>
