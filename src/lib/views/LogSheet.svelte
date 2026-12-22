<script lang="ts">
	import { logTo } from '#lib/client/shell.svelte.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { focus } from '#lib/ui/styles.ts';

	let {
		open = $bindable(false),
		tables
	}: { open?: boolean; tables: { id: string; name: string }[] } = $props();
</script>

<Dialog bind:open title={words.log} readFirst onCloseAutoFocus={(event) => event.preventDefault()}>
	<div class="-mx-2 flex flex-col">
		{#each tables as table (table.id)}
			<button
				type="button"
				class="flex h-cta shrink-0 items-center rounded-box px-2 text-left text-lg transition-colors motion hover:bg-tint {focus}"
				onclick={() => {
					open = false;
					logTo(table.id);
				}}
			>
				<span class="truncate">{table.name}</span>
			</button>
		{/each}
	</div>
</Dialog>
