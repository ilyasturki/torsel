<script lang="ts">
	import { approveReach, assistant, withdrawReach } from '#lib/client/assistant.svelte.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import type { ReachAsk, ThreadAction } from '#lib/core/thread.ts';
	import { changes } from '#lib/i18n/changes.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';

	let {
		action,
		ask,
		onapproved
	}: { action: ThreadAction; ask: ReachAsk; onapproved?: () => void } = $props();

	const SHOWN = 5;

	let open = $state(false);
	let busy = $state(false);
	let problem = $state('');

	const urls = $derived(open ? ask.urls : ask.urls.slice(0, SHOWN));

	async function answer(send: (action: ThreadAction) => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await send(action);
			if (send === approveReach) onapproved?.();
		} catch (error) {
			refusedOffline('assistant', error);
			problem = error instanceof ApiError ? error.message : '';
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex flex-col gap-2 px-2 pb-2 pl-8" data-testid="reach-ask">
	<div class="text-sm break-all text-ink-3">
		{words.sends}
		{#each urls as url (url)}
			<p class="font-mono">{url}</p>
		{/each}
	</div>
	{#if ask.urls.length > SHOWN}
		<button
			type="button"
			class="self-start text-sm text-ink-3 underline hover:text-ink"
			onclick={() => (open = !open)}
		>
			{open ? changes.showLess : changes.showAll(ask.urls.length)}
		</button>
	{/if}
	{#if ask.approved}
		<p class="text-sm text-ink-3">{words.approved}</p>
		<Button class="self-start" disabled={busy} onclick={() => void answer(withdrawReach)}>
			{words.remove}
		</Button>
	{:else}
		<Button
			class="self-start"
			variant="primary"
			disabled={busy || assistant.busy}
			onclick={() => void answer(approveReach)}
		>
			{words.approve}
		</Button>
	{/if}
	{#if problem}
		<p class="text-sm text-ink-3" role="alert">{problem}</p>
	{/if}
</div>
