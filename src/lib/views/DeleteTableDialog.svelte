<script lang="ts">
	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { HOME } from '#lib/client/nav.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { deleteRecords } from '#lib/core/actions.ts';
	import type { TableDef } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	let { open = $bindable(false), table }: { open?: boolean; table: TableDef } = $props();

	const rows = $derived.by(() => {
		void app.version;
		return app.ws.rows(table.id).length;
	});

	function remove(): void {
		const label = words.tableDeleted(table.name);
		const group = app.apply(deleteRecords(app.ws, [table.id]), label);
		showToast(label, group?.id ?? null);
		open = false;
		void goto(HOME);
	}
</script>

<Dialog bind:open title={words.deleteAsk(table.name)} readFirst>
	<p>{words.deleteMeans(rows)}</p>
	{#snippet footer()}
		<Button class="flex-1" onclick={() => (open = false)}>{common.cancel}</Button>
		<Button class="flex-1" variant="primary" onclick={remove}>{common.delete}</Button>
	{/snippet}
</Dialog>
