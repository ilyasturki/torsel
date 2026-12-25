<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { connectors, trySpec } from '#lib/client/connectors.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import type { Sample } from '#lib/core/connector.ts';
	import type { ConnectionAsk } from '#lib/core/thread.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';
	import Input from '#lib/ui/Input.svelte';

	import ConnectionSent from './ConnectionSent.svelte';

	let { ask }: { ask: ConnectionAsk } = $props();

	const connector = $derived(connectors.find(ask.id));

	let key = $state('');
	let busy = $state(false);
	let problem = $state('');
	// What the typed key brought back: shown before the person says yes.
	let tried = $state<{ version: number; key: string; results: Sample[] } | null>(null);

	$effect(() => void connectors.load());

	const needsKey = $derived(
		connector !== undefined && connector.auth.kind !== 'none' && !connector.hasKey
	);
	// A try of an earlier version says nothing about where this one sends the key.
	const current = $derived(tried?.version === connector?.version ? tried : null);
	// Nothing was read from it yet: its address is the assistant's own, so the person tries it first.
	const unread = $derived(needsKey || connector?.sample.length === 0);
	const untried = $derived(unread && current?.key !== key);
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
			if (untried) {
				const { name, url, items, title, subtitle, values, auth } = one;
				const read = await trySpec(
					{ name, url, items, title, subtitle, values, auth },
					one.example ?? name,
					{ id: one.id, secret: needsKey ? key : null }
				);
				tried = { version: one.version, key, results: read.results };
				return;
			}
			await connectors.approve(one.id, one.version, needsKey ? key : null);
			key = '';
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
		{:else if connector.approved}
			<p class="text-sm text-ink-3">{words.approved}</p>
		{:else}
			<ConnectionSent {connector} {results} />
			<form
				class="flex gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					approve();
				}}
			>
				{#if needsKey}
					<Input
						class="min-w-0 flex-1"
						type="password"
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						data-1p-ignore
						aria-label={words.key}
						placeholder={words.key}
						bind:value={key}
					/>
				{/if}
				<Button type="submit" variant="primary" disabled={busy || (needsKey && key === '')}>
					{untried ? words.test : words.approve}
				</Button>
			</form>
		{/if}
		{#if problem}
			<p class="text-sm text-ink-3" role="alert">{problem}</p>
		{/if}
	</div>
{/if}
