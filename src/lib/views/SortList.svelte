<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { SortKey } from '#lib/core/model.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Button from '#lib/ui/Button.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Select from '#lib/ui/Select.svelte';

	let {
		tableId,
		sorts,
		onchange
	}: { tableId: string; sorts: SortKey[]; onchange: (next: SortKey[]) => void } = $props();

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId).filter((field) => field.type !== 'image');
	});
	const free = $derived(fields.filter((field) => !sorts.some((key) => key.field === field.id)));

	const options = (own: string) =>
		fields
			.filter((field) => field.id === own || free.includes(field))
			.map((field) => ({ value: field.id, label: field.name, icon: fieldIcon(field.type) }));
</script>

<div class="flex flex-col gap-2">
	{#each sorts as key, at (key.field)}
		<div class="flex items-center gap-2">
			<span class="min-w-0 flex-1">
				<Select
					aria-label={ruleWords.field}
					options={options(key.field)}
					value={key.field}
					onchange={(field) => onchange(sorts.with(at, { ...key, field }))}
				/>
			</span>
			<Button
				class="shrink-0"
				onclick={() =>
					onchange(sorts.with(at, { ...key, dir: key.dir === 'desc' ? 'asc' : 'desc' }))}
			>
				<Icon name={key.dir === 'desc' ? 'arrow-down' : 'arrow-up'} />
				{key.dir === 'desc' ? words.descending : words.ascending}
			</Button>
			<IconButton
				icon="x"
				label={words.removeSort(app.ws.field(key.field)?.name ?? '')}
				onclick={() => onchange(sorts.toSpliced(at, 1))}
			/>
		</div>
	{/each}
	{#if free.length > 0}
		<Button
			variant="ghost"
			class="self-start"
			onclick={() => onchange([...sorts, { field: free[0].id, dir: 'asc' }])}
		>
			<Icon name="plus" />{words.addSort}
		</Button>
	{/if}
</div>
