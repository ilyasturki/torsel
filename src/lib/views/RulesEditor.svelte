<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { ColorRule, Condition } from '#lib/core/conditions.ts';
	import { sortsOf, type SortKey, type Value } from '#lib/core/model.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { rules as words } from '#lib/i18n/rules.ts';

	import ColorRules from './ColorRules.svelte';
	import FilterList from './FilterList.svelte';
	import SortList from './SortList.svelte';

	let { viewId, kind }: { viewId: string; kind: 'filter' | 'colors' } = $props();

	const view = $derived.by(() => {
		void app.version;
		return app.ws.view(viewId);
	});

	/** No toast: the sheet shows what it just did. */
	function save(
		key: 'filters' | 'sort' | 'colors',
		next: Condition[] | SortKey[] | ColorRule[],
		label: string
	): void {
		// No list and an empty one show the same view: nothing to write.
		if (view === undefined || JSON.stringify(next) === JSON.stringify(view.config[key] ?? [])) {
			return;
		}
		const config = JSON.parse(JSON.stringify({ ...view.config, [key]: next })) as Value;
		app.apply(updateRecord(app.ws, view.id, { config }), label);
	}
</script>

{#if view !== undefined}
	{#if kind === 'filter'}
		<div class="flex flex-col gap-3">
			<FilterList
				tableId={view.table}
				filters={view.config.filters ?? []}
				onchange={(filters: Condition[]) =>
					save(
						'filters',
						filters,
						filters.length === 0 ? words.filtersCleared : words.filtersChanged
					)}
			/>
			<hr class="-mx-3 border-rule max-sm:-mx-4" />
			<SortList
				tableId={view.table}
				sorts={sortsOf(view.config)}
				onchange={(sorts: SortKey[]) =>
					save('sort', sorts, sorts.length === 0 ? gridWords.sortCleared : gridWords.sortChanged)}
			/>
		</div>
	{:else}
		<ColorRules
			tableId={view.table}
			rules={view.config.colors ?? []}
			onchange={(colors: ColorRule[]) => save('colors', colors, words.colorsChanged)}
		/>
	{/if}
{/if}
