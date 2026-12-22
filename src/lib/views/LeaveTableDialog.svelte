<script lang="ts">
	import { goto } from '$app/navigation';

	import { ApiError, request, sentence } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { HOME } from '#lib/client/nav.ts';
	import { leaving, syncNow } from '#lib/client/sync.svelte.ts';
	import type { TableDef } from '#lib/core/model.ts';
	import { share as words } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	let { open = $bindable(false), table }: { open?: boolean; table: TableDef } = $props();

	let busy = $state(false);
	let problem = $state<string | null>(null);

	const owner = $derived(app.ws.base(table.base)?.name ?? '');

	$effect(() => {
		if (open) problem = null;
	});

	async function leave(): Promise<void> {
		if (busy) return;
		busy = true;
		problem = null;
		try {
			// What was edited here still belongs in the owner's table.
			await syncNow();
			leaving.add(table.base);
			await request(`/api/invitations/${table.base}`, { method: 'DELETE' });
			open = false;
			await goto(HOME);
			await syncNow();
		} catch (error) {
			leaving.delete(table.base);
			problem =
				error instanceof ApiError && error.status >= 400 && error.status < 500
					? sentence(error.message)
					: words.failed;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog bind:open title={words.leaveTitle(table.name)} readFirst>
	<p>{words.leaveMeans(owner)}</p>
	{#if problem !== null}
		<p class="mt-3 rounded-box bg-tint p-2" role="alert">{problem}</p>
	{/if}
	{#snippet footer()}
		<Button class="flex-1" onclick={() => (open = false)}>{words.stay}</Button>
		<Button class="flex-1" variant="primary" onclick={() => void leave()}>{words.leave}</Button>
	{/snippet}
</Dialog>
