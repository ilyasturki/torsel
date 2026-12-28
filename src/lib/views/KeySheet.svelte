<script lang="ts">
	import { untrack } from 'svelte';

	import { ApiError } from '#lib/client/api.ts';
	import { connectors } from '#lib/client/connectors.svelte.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import { keying } from '#lib/client/keying.svelte.ts';
	import type { Connector, Sample } from '#lib/core/connector.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Input from '#lib/ui/Input.svelte';

	import ConnectionResults from './ConnectionResults.svelte';

	// As it was shown: the key goes there, and the server refuses if it changed since.
	let shown = $state.raw<Connector>();
	let key = $state('');
	let busy = $state(false);
	let problem = $state('');
	let answer = $state.raw<{ results: Sample[]; word: string } | null>(null);
	// Sheets stack in the order they mount: a new one each time lands over the one asking for it.
	let openings = $state(0);

	$effect.pre(() => {
		if (keying.service === null) return;
		untrack(() => {
			openings += 1;
			busy = false;
			shown = connectors.find(keying.service ?? '');
			key = '';
			problem = '';
			answer = null;
		});
	});

	async function check(): Promise<void> {
		const one = shown;
		if (one === undefined || busy || key.trim() === '') return;
		const opening = openings;
		busy = true;
		problem = '';
		try {
			const taken = await connectors.setKey(one.id, one.version, key);
			// A sheet opened since is another service's: nothing of this call belongs on it.
			if (opening === openings) answer = taken;
		} catch (error) {
			refusedOffline('lookup', error);
			await connectors.load();
			if (opening === openings) {
				problem = error instanceof ApiError ? error.message : '';
				shown = connectors.find(one.id) ?? one;
			}
		} finally {
			if (opening === openings) busy = false;
		}
	}
</script>

{#key openings}
	<Dialog
		bind:open={
			() => keying.service !== null,
			(open) => {
				if (!open) keying.service = null;
			}
		}
		title={shown?.name ?? ''}
		onsubmit={() => void check()}
	>
		{#if answer !== null}
			<div class="flex flex-col gap-2" role="status">
				{#if answer.results.length === 0}
					<p class="flex gap-2 break-words">
						<Icon name="warn" class="mt-1 size-4 shrink-0 text-warn" />{words.noResult(answer.word)}
					</p>
				{:else}
					<p class="flex items-center gap-2 font-medium">
						<Icon name="check" />{words.keyWorks}
					</p>
					<p class="text-sm break-words text-ink-3">{words.answered(answer.word)}</p>
					<ConnectionResults results={answer.results} />
				{/if}
			</div>
		{:else if shown !== undefined}
			<div class="flex flex-col gap-2">
				<p class="text-sm break-all text-ink-3">{words.keyGoes(shown.host)}</p>
				<Input
					type="password"
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					data-1p-ignore
					aria-label={words.yourKey}
					placeholder={words.yourKey}
					bind:value={key}
				/>
				<p class="min-h-5 text-sm text-warn" role="alert">{problem}</p>
			</div>
		{/if}
		{#snippet footer()}
			<div class="flex-1"></div>
			{#if answer !== null}
				<Button variant="primary" onclick={() => (keying.service = null)}>{words.done}</Button>
			{:else}
				<Button variant="primary" disabled={busy || key.trim() === ''} onclick={() => void check()}>
					{words.check}
				</Button>
			{/if}
		{/snippet}
	</Dialog>
{/key}
