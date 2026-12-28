<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { focus } from '#lib/ui/styles.ts';

	import { phraseOf, phraseText } from './rules.ts';

	let { view, onclick }: { view: ViewDef; onclick: () => void } = $props();

	const filters = $derived(view.type === 'entry' ? [] : (view.config.filters ?? []));
	const first = $derived.by(() => {
		void app.version;
		const condition = filters[0];
		if (condition === undefined) return null;
		const phrase = phraseOf(app.ws, view.table, condition);
		// « is » goes without saying: the column and its values read on their own.
		const said = phraseText({ ...phrase, field: '' }).trim();
		const plain = phrase.op === 'is' || phrase.op === 'any-of';
		return {
			field: phrase.field,
			said: plain ? said.slice(ruleWords.ops[phrase.op].length).trim() : said
		};
	});

	function clear(): void {
		const config = { ...view.config, filters: [] };
		applyWithUndo(updateRecord(app.ws, view.id, { config }), words.filterCleared);
	}
</script>

{#if first !== null}
	<div class="flex h-control max-w-full min-w-0 shrink items-center rounded-box bg-selected">
		<button
			type="button"
			class="flex h-full min-w-0 items-center gap-1.5 rounded-box pr-1 pl-3 font-medium {focus}"
			data-rules="filter"
			{onclick}
		>
			{#if first.field !== ''}<span class="shrink-0 text-ink-3">{first.field}</span>{/if}
			<span class="max-w-48 truncate">{first.said}</span>
			{#if filters.length > 1}<span class="shrink-0 text-ink-3">+{filters.length - 1}</span>{/if}
		</button>
		<IconButton icon="x" label={words.clearFilter} variant="ink" onclick={clear} />
	</div>
{/if}
