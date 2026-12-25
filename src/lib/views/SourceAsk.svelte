<script lang="ts">
	import { ApiError } from '#lib/client/api.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import { reach } from '#lib/client/reach.ts';
	import { changeLinked, readLinked, unlink } from '#lib/client/sources.ts';
	import type { SourceState } from '#lib/core/source.ts';
	import type { SourceAsk } from '#lib/core/thread.ts';
	import { connections } from '#lib/i18n/connections.ts';
	import { sources as words } from '#lib/i18n/sources.ts';
	import Button from '#lib/ui/Button.svelte';

	let { ask }: { ask: SourceAsk } = $props();

	// null: the table has no source anymore; undefined until the server said.
	let source = $state<SourceState | null | undefined>();
	let busy = $state(false);
	let problem = $state('');

	$effect(() => {
		const table = ask.id;
		return reach(
			() => readLinked(table),
			(state) => (source = state),
			(offline) => (source = offline ? undefined : null)
		);
	});

	function problemText(code: string): string {
		const text = words.problems[code as keyof typeof words.problems];
		return typeof text === 'string' ? text : '';
	}

	async function confirm(): Promise<void> {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			if (ask.ask === 'stop') {
				await unlink(ask.id);
				source = null;
			} else {
				const ran = await changeLinked(ask.id, { url: ask.url });
				source = ran.source;
				if (ran.outcome !== null && !ran.outcome.ok) problem = problemText(ran.outcome.problem);
			}
		} catch (error) {
			refusedOffline('source', error);
			problem = error instanceof ApiError ? error.message : '';
		} finally {
			busy = false;
		}
	}
</script>

{#if source !== undefined}
	<div class="flex flex-col gap-2 px-2 pb-2 pl-8" data-testid="source-ask">
		{#if ask.ask === 'link'}
			<p class="flex flex-wrap items-baseline gap-x-1.5 text-sm break-all">
				<span class="rounded-box bg-removed px-1 text-removed-ink line-through">{ask.was}</span>
				<span class="text-ink-3">→</span>
				<span class="rounded-box bg-added px-1 text-added-ink">{ask.url}</span>
			</p>
			{#if ask.losesKey && source !== null && (source.url !== ask.url || !source.hasKey)}
				<p class="text-sm text-ink-3">{words.losesKey}</p>
			{/if}
		{/if}
		{#if source === null}
			<p class="text-sm text-ink-3">{words.stopped}</p>
		{:else if ask.ask === 'stop'}
			<Button class="self-start" disabled={busy} onclick={() => void confirm()}>
				{words.stop}
			</Button>
		{:else if source.url === ask.url}
			<p class="text-sm text-ink-3">{connections.approved}</p>
		{:else}
			<Button class="self-start" variant="primary" disabled={busy} onclick={() => void confirm()}>
				{connections.approve}
			</Button>
		{/if}
		{#if problem}
			<p class="text-sm text-ink-3" role="alert">{problem}</p>
		{/if}
	</div>
{/if}
