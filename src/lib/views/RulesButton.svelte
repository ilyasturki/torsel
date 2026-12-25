<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';

	import { filteredRows } from './grid.ts';
	import { conditionText, formulaHits } from './rules.ts';

	let { view, onclick }: { view: ViewDef; onclick: () => void } = $props();

	const filters = $derived(view.type === 'entry' ? [] : (view.config.filters ?? []));
	const said = $derived.by(() => {
		void app.version;
		return filters.map((item) => conditionText(app.ws, view.table, item)).join(', ');
	});
	const count = $derived.by(() => {
		void app.version;
		if (filters.length === 0) return '';
		const hits = formulaHits((stored) => app.formulaPreview(view.table, stored));
		const kept = filteredRows(app.ws, view.table, view.config, app.computed(view.table), hits);
		return words.shownOf(kept.length, app.ws.rows(view.table).length);
	});

	function clear(): void {
		const config = { ...view.config, filters: [] };
		applyWithUndo(updateRecord(app.ws, view.id, { config }), words.filterCleared);
	}
</script>

{#if filters.length > 0}
	<div class="flex max-w-full min-w-0 shrink items-center">
		<Button
			variant="ghost"
			class="min-w-0 shrink px-2 text-ink"
			aria-label="{ruleWords.filter} ({filters.length}): {said}, {count}"
			data-rules="filter"
			{onclick}
		>
			<Icon name="filter" class="size-4 shrink-0" />
			<span class="max-w-60 truncate">{said}</span>
			<span class="shrink-0 font-normal text-ink-3 tabular-nums">{count}</span>
		</Button>
		<IconButton icon="x" label={words.clearFilter} onclick={clear} />
	</div>
{/if}
