<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { connectors } from '#lib/client/connectors.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';

	import ConnectionAsk from './ConnectionAsk.svelte';
	import ConnectionForm from './ConnectionForm.svelte';

	const NEW = 'new';

	let editing = $state<string | null>(null);
	let problem = $state('');

	$effect(() => void connectors.load());

	async function attempt(act: () => Promise<void>): Promise<boolean> {
		problem = '';
		try {
			await act();
			return true;
		} catch (error) {
			refusedOffline('lookup', error);
			problem = error instanceof ApiError ? error.message : '';
			return false;
		}
	}

	async function remove(id: string): Promise<void> {
		if (!(await attempt(() => connectors.remove(id)))) return;
		showToast(words.removed, () => void attempt(() => connectors.restore(id)));
	}
</script>

{#each connectors.list ?? [] as connector (connector.id)}
	{#if editing === connector.id}
		<ConnectionForm {connector} ondone={() => (editing = null)} />
	{:else}
		<div class="flex flex-col" data-testid="connection">
			<div class="flex min-h-row items-center justify-between gap-3">
				<span class="flex min-w-0 flex-col">
					<span class="truncate">{connector.name}</span>
					<span class="truncate text-sm text-ink-3">
						{#if !connector.approved}
							{words.waiting}
						{:else if connector.auth.kind !== 'none' && !connector.hasKey}
							{words.refused.key}
						{:else}
							{connector.host}
						{/if}
					</span>
				</span>
				<span class="flex shrink-0 gap-1">
					<Button variant="ghost" onclick={() => (editing = connector.id)}>{words.edit}</Button>
					<Button variant="ghost" onclick={() => void remove(connector.id)}>
						{words.remove}
					</Button>
				</span>
			</div>
			{#if !connector.approved}
				<div class="-mx-2 -ml-8">
					<ConnectionAsk ask={{ id: connector.id, ask: 'approve' }} />
				</div>
			{/if}
		</div>
	{/if}
{/each}
{#if problem}<p role="alert">{problem}</p>{/if}
{#if editing === NEW}
	<ConnectionForm connector={null} ondone={() => (editing = null)} />
{:else}
	<Button class="self-start" onclick={() => (editing = NEW)}>{words.add}</Button>
{/if}
