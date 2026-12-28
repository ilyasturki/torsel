<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { connectors, trySpec } from '#lib/client/connectors.svelte.ts';
	import { keying } from '#lib/client/keying.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { missesKey } from '#lib/core/connector.ts';
	import type { Sample } from '#lib/core/connector.ts';
	import type { ConnectionAsk } from '#lib/core/thread.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import ConnectionSent from './ConnectionSent.svelte';

	let { ask }: { ask: ConnectionAsk } = $props();

	const connector = $derived(connectors.find(ask.id));

	let busy = $state(false);
	let problem = $state('');
	// What a try brought back: shown before the person says yes.
	let tried = $state<{ version: number; results: Sample[] } | null>(null);

	$effect(() => void connectors.load());

	// A try of an earlier version says nothing about this one.
	const current = $derived(tried?.version === connector?.version ? tried : null);
	// Nothing was read from it yet: the person tries it first, unless that takes a key.
	const unread = $derived(connector?.auth.kind === 'none' && connector.sample.length === 0);
	const results = $derived(unread ? (current?.results ?? []) : (connector?.sample ?? []));

	async function run(work: () => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await work();
		} catch (error) {
			refusedOffline('lookup', error);
			problem = error instanceof ApiError ? error.message : '';
			// It may have been revised since this card read it.
			await connectors.load();
		} finally {
			busy = false;
		}
	}

	function approve(): void {
		const one = connector;
		if (one === undefined) return;
		void run(async () => {
			if (unread && current === null) {
				const { name, url, body, items, title, subtitle, values, auth } = one;
				const read = await trySpec(
					{ name, url, body, items, title, subtitle, values, auth },
					one.example ?? name,
					{ id: one.id }
				);
				tried = { version: one.version, results: read.results };
				return;
			}
			await connectors.approve(one.id, one.version);
		});
	}
</script>

{#if connector !== undefined}
	<div class="flex flex-col gap-2 px-2 pb-2 pl-8" data-testid="connection-ask">
		{#if ask.ask === 'remove'}
			<Button
				class="self-start"
				disabled={busy}
				onclick={() =>
					void run(async () => {
						await connectors.remove(connector.id);
						showToast(words.removed);
					})}
			>
				{words.remove}
			</Button>
		{:else if !connector.approved}
			<ConnectionSent {connector} {results} />
			<Button class="self-start" variant="primary" disabled={busy} onclick={approve}>
				{unread && current === null ? words.test : words.approve}
			</Button>
		{:else if missesKey(connector)}
			<p class="flex items-center gap-1 text-sm text-warn">
				<Icon name="warn" class="size-4 shrink-0" />{words.keyMissing}
			</p>
			<Button class="self-start" onclick={() => (keying.service = connector.id)}>
				{words.addKey}
			</Button>
		{:else}
			<p class="text-sm text-ink-3">{words.approved}</p>
		{/if}
		{#if problem}
			<p class="text-sm text-ink-3" role="alert">{problem}</p>
		{/if}
	</div>
{/if}
