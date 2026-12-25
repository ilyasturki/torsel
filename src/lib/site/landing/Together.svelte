<script lang="ts">
	import type { Attachment } from 'svelte/attachments';

	import { common } from '#lib/i18n/common.ts';
	import { share } from '#lib/i18n/share.ts';
	import { site as t } from '#lib/i18n/site.ts';
	import Icon from '#lib/ui/Icon.svelte';

	import Paper from './Paper.svelte';
	import Window from './Window.svelte';

	let answer = $state<'pending' | 'accepted' | 'refused'>('pending');

	// Each answer removes the button pressed, so focus goes to the one that takes its place.
	let pressed = false;
	const follow: Attachment<HTMLElement> = (node) => {
		if (pressed) node.focus();
	};
	function show(next: typeof answer): void {
		pressed = true;
		answer = next;
	}

	const books = $derived(t.bookTitles.slice(0, 3).map((title, i) => ({ title, read: i === 0 })));
</script>

<div class="flex w-full flex-col items-center gap-10 md:flex-row md:justify-center lg:gap-16">
	<Paper sheet="books" alt={t.booksAlt} width={640} height={452} class="w-60 -rotate-2 md:w-72" />
	<Window class="w-full max-w-md">
		<div aria-live="polite">
			{#if answer === 'pending'}
				<div class="flex flex-col gap-5 p-5">
					<div class="flex items-start gap-3">
						<span
							class="flex size-10 shrink-0 items-center justify-center circle bg-tint-2 font-semibold"
							aria-hidden="true"
						>
							{t.inviter[0]}
						</span>
						<p class="text-base leading-snug font-medium text-balance">
							{share.invites(t.inviter, t.books)}
						</p>
					</div>
					<div class="flex gap-2">
						<button
							type="button"
							class="h-12 flex-1 rounded-box bg-accent text-base font-semibold text-on-accent transition-opacity motion hover:opacity-90"
							{@attach follow}
							onclick={() => show('accepted')}
						>
							{share.accept}
						</button>
						<button
							type="button"
							class="h-12 rounded-box bg-button px-5 text-base font-medium transition-colors motion hover:bg-button-hover"
							onclick={() => show('refused')}
						>
							{share.refuse}
						</button>
					</div>
				</div>
			{:else if answer === 'refused'}
				<div class="flex items-center justify-between gap-3 p-5 text-base">
					<p>{share.refusedOne}</p>
					<button
						type="button"
						class="min-h-control rounded-box bg-button px-3 font-medium hover:bg-button-hover"
						{@attach follow}
						onclick={() => show('pending')}
					>
						{common.undo}
					</button>
				</div>
			{:else}
				<table class="w-full border-collapse text-base">
					<caption class="bg-canvas px-4 py-3 text-left">
						<span class="font-semibold">{t.books}</span>
						<span class="block text-ink-3">{share.sharedBy(t.inviter)}</span>
					</caption>
					<thead>
						<tr class="border-b border-rule text-left text-ink-3">
							<th scope="col" class="h-9 px-4 font-medium">{t.book}</th>
							<th scope="col" class="h-9 px-4 text-right font-medium">{t.read}</th>
						</tr>
					</thead>
					<tbody>
						{#each books as book (book.title)}
							<tr class="enter border-b border-rule">
								<td class="h-11 px-4">{book.title}</td>
								<td class="h-11 px-4">
									{#if book.read}
										<Icon name="check" class="ml-auto size-5" />
										<span class="sr-only">{t.read}</span>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				<button
					type="button"
					class="m-2 min-h-control rounded-box px-2 text-base text-ink-3 hover:bg-tint hover:text-ink"
					{@attach follow}
					onclick={() => show('pending')}
				>
					{t.again}
				</button>
			{/if}
		</div>
	</Window>
</div>
