<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { chip, chipOff } from '#lib/ui/styles.ts';

	// Names a picked suggestion knows and the field lacks: each becomes a choice only once tapped.
	let {
		id,
		names,
		value,
		label = false,
		onpick
	}: {
		id: string;
		names: string[];
		value: Value | undefined;
		/** Said before the chips where no box of the field is beside them. */
		label?: boolean;
		onpick: (value: Value) => void;
	} = $props();

	const field = $derived.by((): FieldDef | undefined => {
		void app.version;
		return app.ws.field(id);
	});
	const held = $derived(
		(Array.isArray(value) ? value : [value]).filter((name) => typeof name === 'string') as string[]
	);
	const open = $derived(
		names.filter(
			(name) => !held.includes(name) && !field?.choices.some((choice) => choice.name === name)
		)
	);
</script>

{#if field !== undefined && open.length > 0 && app.owns(field.table)}
	<div class="flex flex-wrap items-center gap-1" role="group" aria-label={field.name}>
		{#if label}<span class="mr-1 text-sm text-ink-3">{field.name}</span>{/if}
		{#each open as name (name)}
			<button
				type="button"
				class="{chip} {chipOff}"
				onclick={() => onpick(field.type === 'choices' ? [...held, name] : name)}
			>
				<Icon name="plus" />{name}
			</button>
		{/each}
	</div>
{/if}
