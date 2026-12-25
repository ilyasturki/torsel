<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { countOutbox, outbox } from '#lib/client/images.svelte.ts';
	import { typedTables } from '#lib/client/typed.ts';
	import { downloadBackup } from '#lib/client/shell.svelte.ts';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	let {
		open = $bindable(false),
		title,
		confirm,
		erases,
		exports = true,
		onconfirm
	}: {
		open?: boolean;
		title: string;
		confirm: string;
		/** Whether leaving destroys what was never sent. */
		erases: boolean;
		/** False where whoever is asked must not read what is stored. */
		exports?: boolean;
		onconfirm: () => void;
	} = $props();

	$effect(() => {
		if (open) void countOutbox();
	});

	// A row typed but not added counts as a change.
	const typed = $derived.by(() => {
		void app.version;
		return open ? typedTables(app.ws).length : 0;
	});
	const changes = $derived(app.pending + typed);
	const unsent = $derived(changes + outbox.waiting);
</script>

<Dialog bind:open {title} readFirst>
	<p>
		{#if unsent === 0}
			{settingsWords.cantUndo}
		{:else}
			{(erases ? words.lost : words.kept)(changes, outbox.waiting)}
			{#if outbox.waiting > 0}{words.noPhotos}{/if}
		{/if}
	</p>
	{#snippet footer()}
		{#if exports}
			<Button class="flex-1" onclick={downloadBackup}>{settingsWords.export}</Button>
		{/if}
		<Button class="flex-1" variant="primary" onclick={onconfirm}>{confirm}</Button>
	{/snippet}
</Dialog>
