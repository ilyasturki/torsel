<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import { conditionText } from './rules.ts';

	let { view, onclick }: { view: ViewDef; onclick: () => void } = $props();

	const filters = $derived(view.type === 'entry' ? [] : (view.config.filters ?? []));
	const said = $derived.by(() => {
		void app.version;
		return filters.map((item) => conditionText(app.ws, view.table, item)).join(', ');
	});
</script>

{#if filters.length > 0}
	<Button
		variant="ghost"
		class="min-w-0 shrink px-2 text-ink"
		aria-label="{words.filter} ({filters.length})"
		data-rules="filter"
		{onclick}
	>
		<Icon name="filter" class="size-4 shrink-0" />
		<span class="max-w-60 truncate">{said}</span>
	</Button>
{/if}
