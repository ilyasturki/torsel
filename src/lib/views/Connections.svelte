<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { assistant } from '#lib/client/assistant.svelte.ts';
	import { connectors } from '#lib/client/connectors.svelte.ts';
	import { keying } from '#lib/client/keying.svelte.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { sync } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { missesKey } from '#lib/core/connector.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import ConnectionAsk from './ConnectionAsk.svelte';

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

	function connect(): void {
		if (sync.status === 'offline') showToast(shellWords.askOffline);
		else shell.draft = words.connectDraft;
	}
</script>

{#each connectors.list ?? [] as connector (connector.id)}
	<div class="flex flex-col" data-testid="connection">
		<div class="flex min-h-row flex-wrap items-center gap-x-3 py-1">
			<span class="flex min-w-0 flex-1 basis-40 flex-col">
				<span class="truncate">{connector.name}</span>
				<span class="truncate text-sm text-ink-3">{connector.host}</span>
				{#if !connector.approved}
					<span class="text-sm text-ink-3">{words.waiting}</span>
				{:else if missesKey(connector)}
					<span class="flex items-center gap-1 text-sm text-warn">
						<Icon name="warn" class="size-4 shrink-0" />{words.keyMissing}
					</span>
				{:else if connector.auth.kind !== 'none'}
					<span class="text-sm text-ink-3">{words.keySaved}</span>
				{/if}
			</span>
			<span class="ml-auto flex shrink-0 gap-1">
				{#if connector.approved && connector.auth.kind !== 'none'}
					<Button
						variant={missesKey(connector) ? 'secondary' : 'ghost'}
						onclick={() => (keying.service = connector.id)}
					>
						{missesKey(connector) ? words.addKey : words.changeKey}
					</Button>
				{/if}
				<Button variant="ghost" onclick={() => void remove(connector.id)}>{words.remove}</Button>
			</span>
		</div>
		{#if !connector.approved}
			<div class="-mx-2 mt-1 -ml-8">
				<ConnectionAsk ask={{ id: connector.id, ask: 'approve' }} />
			</div>
		{/if}
	</div>
{/each}
{#if problem}<p role="alert">{problem}</p>{/if}
{#if assistant.available}
	<Button class="self-start" onclick={connect}>
		<Icon name="spark" />{words.connect}
	</Button>
{/if}
