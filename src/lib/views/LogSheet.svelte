<script lang="ts">
	import { logTo } from '#lib/client/shell.svelte.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Row from '#lib/ui/Row.svelte';

	let {
		open = $bindable(false),
		tables
	}: { open?: boolean; tables: { id: string; name: string; base: string }[] } = $props();
</script>

<Dialog bind:open title={words.log} readFirst onCloseAutoFocus={(event) => event.preventDefault()}>
	<div class="-mx-4 flex flex-col">
		{#each tables as table (table.id)}
			{@const owner = app.ws.sharedBases().find((base) => base.id === table.base)?.name}
			<Row
				value={owner === undefined ? undefined : shareWords.sharedBy(owner)}
				onclick={() => {
					open = false;
					logTo(table.id);
				}}
			>
				{table.name}
			</Row>
		{/each}
	</div>
</Dialog>
