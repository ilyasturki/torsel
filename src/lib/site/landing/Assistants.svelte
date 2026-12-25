<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';
	import Icon from '#lib/ui/Icon.svelte';

	import Window from './Window.svelte';
</script>

<div class="flex w-full flex-col items-center gap-6 md:flex-row md:items-stretch md:justify-center">
	<!-- Another company's chat, so none of the app's greys: paper, like the sheets. -->
	<div class="site-chat flex w-full max-w-sm flex-col gap-4 bg-raised p-4 text-base text-ink cast">
		<p class="font-semibold">{t.assistantName}</p>
		<p class="site-bubble max-w-6/7 self-end bg-tint-2 px-3.5 py-2.5 text-balance">
			{t.assistantAsk}
		</p>
		<p class="flex items-center gap-2 self-start text-base text-ink-3">
			<Icon name="check" class="size-4" />
			{t.assistantAct}
		</p>
		<p>{t.assistantReply}</p>
	</div>
	<Window class="w-full max-w-sm">
		<p class="bg-canvas px-4 py-3 text-base font-semibold">{t.books}</p>
		<ul class="text-base">
			{#each t.bookTitles as title, i (title)}
				<li
					class="flex h-11 items-center border-b border-rule px-4 {i === 0
						? 'text-ink-3 line-through'
						: ''} {i === 3 ? 'bg-selected font-medium' : ''}"
				>
					{title}
				</li>
			{/each}
		</ul>
	</Window>
</div>
