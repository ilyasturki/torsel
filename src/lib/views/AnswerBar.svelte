<script lang="ts">
	import { assistant } from '#lib/client/assistant.svelte.ts';
	import { lastSentence, toItems } from '#lib/core/thread.ts';
	import { assistant as words } from '#lib/i18n/assistant.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { focus } from '#lib/ui/styles.ts';

	let { onopen }: { onopen: () => void } = $props();

	const said = $derived.by(() => {
		const items = toItems(assistant.rows, assistant.actions);
		const turn = items.slice(items.findLastIndex((item) => item.kind === 'user') + 1);
		const last = turn.findLast(
			(item) => item.kind === 'text' || item.kind === 'event' || item.kind === 'question'
		);
		if (last?.kind === 'question') return last.question;
		if (last?.kind === 'text') return lastSentence(last.text);
		if (last?.kind === 'event') return last.message;
		return '';
	});

	const working = $derived(
		(assistant.step === null ? undefined : words.steps[assistant.step]) ?? words.working
	);
</script>

<div
	class="mx-2 mb-2 flex shrink-0 items-center gap-1 rounded-panel bg-float pr-1 shadow-float"
	data-testid="answer-bar"
>
	<button
		type="button"
		class="min-h-control min-w-0 flex-1 rounded-panel py-2 pl-3 text-left {focus}"
		onclick={onopen}
	>
		<span class="line-clamp-2 {assistant.busy || said === '' ? 'text-ink-3' : ''}">
			{#if !assistant.busy && said === ''}
				<Icon name="spark" class="mr-1 inline size-4" />
			{/if}
			{assistant.busy ? working : said || words.ask}
		</span>
		<span class="sr-only">{words.reopen}</span>
	</button>
	<IconButton
		icon="x"
		label={words.hideAnswer}
		tooltip={false}
		onclick={() => (assistant.answer = null)}
	/>
</div>
