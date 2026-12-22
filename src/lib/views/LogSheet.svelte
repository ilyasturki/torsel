<script lang="ts">
	import { logTo } from '#lib/client/shell.svelte.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { focus } from '#lib/ui/styles.ts';

	let {
		open = $bindable(false),
		tables
	}: { open?: boolean; tables: { id: string; name: string; base: string }[] } = $props();
</script>

<Dialog bind:open title={words.log} readFirst onCloseAutoFocus={(event) => event.preventDefault()}>
	<div class="-mx-2 flex flex-col">
		{#each tables as table (table.id)}
			{@const owner = app.ws.sharedBases().find((base) => base.id === table.base)?.name}
			<button
				type="button"
				class="flex h-cta shrink-0 items-center gap-3 rounded-box px-2 text-left text-lg transition-colors motion hover:bg-tint {focus}"
				onclick={() => {
					open = false;
					logTo(table.id);
				}}
			>
				<span class="min-w-0 flex-1 truncate">{table.name}</span>
				{#if owner !== undefined}
					<span class="max-w-1/2 shrink-0 truncate text-sm text-ink-3" title={owner}>
						{shareWords.sharedBy(owner)}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</Dialog>
