<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { ApiError, request, sentence } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { tableBySlug } from '#lib/client/directory.svelte.ts';
	import { sendableImages } from '#lib/client/images.svelte.ts';
	import { HOME } from '#lib/client/nav.ts';
	import { leaving, sendable, sync, syncNow } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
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
		// By the time the sync ends, another table can be on screen, or this one under a new name.
		const { id, base } = table;
		const at = page.params.table;
		const still = (): boolean =>
			page.params.table === at || tableBySlug(page.params.table ?? '') === id;
		busy = true;
		problem = null;
		try {
			// What was edited here still belongs in the owner's table.
			await syncNow();
			// A sync can end idle with records or photos still to send.
			const unsent =
				sync.status !== 'idle' ||
				sendable().some((rec) => rec.base === base) ||
				(await sendableImages(base));
			if (unsent) {
				if (open && still()) problem = words.notSynced;
				else showToast(words.notSynced);
				return;
			}
			leaving.add(base);
			await request(`/api/invitations/${base}`, { method: 'DELETE' });
			if (still()) {
				open = false;
				await goto(HOME);
			}
			await syncNow();
		} catch (error) {
			leaving.delete(base);
			refusedOffline('share', error);
			const said =
				error instanceof ApiError && error.status >= 400 && error.status < 500
					? sentence(error.message)
					: words.failed;
			if (open && still()) problem = said;
			else showToast(said);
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
