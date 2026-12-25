<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { formatNumber } from '#lib/client/format.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { createBase, deleteRecords, updateRecord } from '#lib/core/actions.ts';
	import type { BaseDef } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	import NameSheet from './NameSheet.svelte';

	let creating = $state(false);
	let renaming = $state<BaseDef | null>(null);
	let deleting = $state<BaseDef | null>(null);

	const bases = $derived.by(() => {
		void app.version;
		return app.ws.bases().map((base) => ({ ...base, tables: app.ws.tables(base.id).length }));
	});

	const doomed = $derived(bases.find((base) => base.id === deleting?.id));

	function remove(base: BaseDef): void {
		const label = words.baseDeleted(base.name);
		const group = app.apply(deleteRecords(app.ws, [base.id]), label);
		showToast(label, group?.id ?? null);
		deleting = null;
	}
</script>

<div class="flex flex-col">
	{#each bases as base (base.id)}
		<div class="flex min-h-row items-center gap-1 py-1" role="group" aria-label={base.name}>
			<span class="flex min-w-0 flex-1 flex-col pr-2">
				<span class="truncate">{base.name}</span>
				<span class="text-sm text-ink-3">
					{words.tableCount(base.tables, formatNumber(base.tables))}
				</span>
			</span>
			<Button variant="ghost" onclick={() => (renaming = base)}>{common.rename}</Button>
			{#if bases.length > 1}
				<Button variant="ghost" onclick={() => (deleting = base)}>{common.delete}</Button>
			{/if}
		</div>
	{/each}
</div>
<Button class="self-start" onclick={() => (creating = true)}>{words.newBase}</Button>

<NameSheet
	bind:open={creating}
	title={words.newBase}
	placeholder={words.basePlaceholder}
	onsave={(name) => applyWithUndo(createBase(app.ws, name).changes, words.baseCreated(name))}
/>
<NameSheet
	open={renaming !== null}
	onclose={() => (renaming = null)}
	title={words.renameBase}
	initial={renaming?.name ?? ''}
	action={common.rename}
	onsave={(name) => {
		if (renaming !== null)
			applyWithUndo(updateRecord(app.ws, renaming.id, { name }), words.baseRenamed);
	}}
/>

{#if doomed !== undefined}
	<Dialog
		bind:open={() => true, () => (deleting = null)}
		title={words.deleteBaseTitle(doomed.name)}
		readFirst
	>
		<p class="text-ink-3">{words.deleteBaseBody(doomed.tables, formatNumber(doomed.tables))}</p>

		{#snippet footer()}
			<div class="flex-1"></div>
			<Button variant="ghost" onclick={() => (deleting = null)}>{common.cancel}</Button>
			<Button variant="primary" onclick={() => remove(doomed)}>{common.delete}</Button>
		{/snippet}
	</Dialog>
{/if}
