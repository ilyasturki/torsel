<script lang="ts">
	import { formatNumber, formatValue } from '#lib/client/format.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import { keys } from '#lib/ui/keys.ts';
	import { focus } from '#lib/ui/styles.ts';

	import type { Summary } from './grid.ts';

	/** `filling`: how many cells Ctrl Enter would write what is being typed into. */
	let { summary, filling = 0 }: { summary: Summary | null; filling?: number } = $props();

	const items = $derived.by(() => {
		if (summary === null) return [];
		const { numbers, cells } = summary;
		const figures =
			numbers === null
				? []
				: (['sum', 'average', 'min', 'max'] as const).map(
						(key) => [key, formatValue(numbers.field, numbers[key])] as const
					);
		return [...figures, ['cells', formatNumber(cells)] as const];
	});

	function copy(key: keyof typeof words.figureCopied, text: string): void {
		void navigator.clipboard.writeText(text);
		showToast(words.figureCopied[key]);
	}
</script>

<div
	class="pointer-events-auto ml-auto flex h-full min-w-0 items-center gap-2 overflow-x-auto bg-band px-3 whitespace-nowrap"
>
	{#if filling > 0}
		<span>
			<b class="font-semibold">{keys('mod', '↵')}</b>
			<span class="text-ink-3">{words.fillsCells(filling)}</span>
		</span>
	{:else}
		{#each items as [key, text] (key)}
			<button
				type="button"
				class="flex h-6.5 items-center gap-1.5 rounded-box px-1.5 transition-colors motion hover:bg-button-hover pointer-coarse:h-9 {focus}"
				title={words.copyValue}
				onmousedown={(event) => event.preventDefault()}
				onclick={() => copy(key, text)}
			>
				<span class="text-ink-3">{words.figures[key]}</span>
				<b class="font-semibold tabular-nums">{text}</b>
			</button>
		{/each}
	{/if}
</div>
