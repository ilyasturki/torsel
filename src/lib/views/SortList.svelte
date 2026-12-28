<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { kindOf } from '#lib/core/conditions.ts';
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

	const way = (key: SortKey): string => {
		const field = app.ws.field(key.field);
		const kind = field === undefined ? 'text' : kindOf(field);
		return words.ways[kind === 'date' || kind === 'number' ? kind : 'text'][key.dir];
	};
	const start = (id: string): SortKey => {
		const field = fields.find((item) => item.id === id);
		return { field: id, dir: field !== undefined && kindOf(field) === 'date' ? 'desc' : 'asc' };
	};
	const picked = (field: (typeof fields)[number]) => ({
		value: field.id,
		label: field.name,
		icon: fieldIcon(field.type)
	});

	const options = (own: string) =>
		fields.filter((field) => field.id === own || free.includes(field)).map(picked);
</script>

<div class="flex flex-col gap-3">
	<h3 class="text-sm font-medium text-ink-3">{words.sortBy}</h3>
	{#each sorts as key, at (at)}
		<div class="flex items-center gap-1">
			<Select
				class="flex-1"
				aria-label={words.sortBy}
				options={options(key.field)}
				value={key.field}
				onchange={(field) => onchange(sorts.with(at, start(field)))}
			/>
			<Button
				class="flex-1 justify-start"
				onclick={() =>
					onchange(sorts.with(at, { ...key, dir: key.dir === 'desc' ? 'asc' : 'desc' }))}
			>
				<Icon name={key.dir === 'desc' ? 'arrow-down' : 'arrow-up'} />{way(key)}
			</Button>
			<IconButton
				icon="x"
				label={words.removeSort(app.ws.field(key.field)?.name ?? '')}
				onclick={() => onchange(sorts.toSpliced(at, 1))}
			/>
		</div>
	{:else}
		<Select
			aria-label={words.sortBy}
			placeholder={words.noSort}
			options={fields.map(picked)}
			value=""
			onchange={(field) => onchange([start(field)])}
		/>
	{/each}
	{#if sorts.length > 0 && free.length > 0}
		<Button
			variant="ghost"
			class="-my-1 self-start"
			onclick={() => onchange([...sorts, start(free[0].id)])}
		>
			<Icon name="plus" />{words.thenBy}
		</Button>
	{/if}
</div>
