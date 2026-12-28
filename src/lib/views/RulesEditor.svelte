<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { ColorRule, Condition } from '#lib/core/conditions.ts';
	import { sortsOf, type Change, type SortKey, type Value } from '#lib/core/model.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { rules as words } from '#lib/i18n/rules.ts';

	import ColorRules from './ColorRules.svelte';
	import FilterList from './FilterList.svelte';
	import SortList from './SortList.svelte';

	let { viewId, kind }: { viewId: string; kind: 'filter' | 'sort' | 'colors' } = $props();

	const view = $derived.by(() => {
		void app.version;
		return app.ws.view(viewId);
	});

	function save(
		key: 'filters' | 'sort' | 'colors',
		next: Condition[] | SortKey[] | ColorRule[],
		label: string,
		apply: (changes: Change[], label: string) => unknown = applyWithUndo
	): void {
		// No list and an empty one show the same view: nothing to write.
		if (view === undefined || JSON.stringify(next) === JSON.stringify(view.config[key] ?? [])) {
			return;
		}
		const config = JSON.parse(JSON.stringify({ ...view.config, [key]: next })) as Value;
		apply(updateRecord(app.ws, view.id, { config }), label);
	}
</script>

{#if view !== undefined}
	{#if kind === 'filter'}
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
	{:else if kind === 'sort'}
		<SortList
			tableId={view.table}
			sorts={sortsOf(view.config)}
			onchange={(sorts: SortKey[]) =>
				sorts.length === 0
					? save('sort', sorts, gridWords.sortCleared)
					: save('sort', sorts, gridWords.sortChanged, (changes, label) =>
							app.apply(changes, label)
						)}
		/>
	{:else}
		<ColorRules
			tableId={view.table}
			rules={view.config.colors ?? []}
			onchange={(colors: ColorRule[]) => save('colors', colors, words.colorsChanged)}
		/>
	{/if}
{/if}
