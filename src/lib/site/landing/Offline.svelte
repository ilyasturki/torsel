<script lang="ts">
	import { page } from '$app/state';

	import { shell } from '#lib/i18n/shell.ts';
	import { site as t } from '#lib/i18n/site.ts';

	import { REPOSITORY } from '../site.ts';
	import Phone from './Phone.svelte';
	import { spending } from './spending.ts';
	import Window from './Window.svelte';
	import { decimal } from './words.ts';

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');
	const money = (value: number): string => decimal(value, locale, 2);

	let airplane = $state(true);
	// The coffees added on the phone, and how many of them the computer has received.
	let added = $state(1);
	let synced = $state(0);

	const [groceries, train, coffee] = $derived(spending(t));
	// Only the latest rows fit, as in a list scrolled to its end.
	const rows = (coffees: number) =>
		[
			{ key: 'g', name: groceries!.name, value: groceries!.value },
			{ key: 't', name: train!.name, value: train!.value },
			...Array.from({ length: coffees }, (_, i) => ({
				key: `c${i}`,
				name: coffee!.name,
				value: coffee!.value
			}))
		].slice(-6);
	const unsent = $derived(added - synced);

	function fly(): void {
		airplane = !airplane;
		if (!airplane) synced = added;
	}

	function add(): void {
		added += 1;
		if (!airplane) synced = added;
	}
</script>

{#snippet plane(size: string)}
	<svg viewBox="0 0 24 24" class={size} fill="currentColor" aria-hidden="true">
		<path
			d="M10.2 3.8a1.8 1.8 0 0 1 3.6 0V9l8 5v2.2l-8-2.6v4.9l2.4 1.8v1.7L12 20.8 7.8 22v-1.7l2.4-1.8v-4.9l-8 2.6V14l8-5Z"
		/>
	</svg>
{/snippet}

<button
	type="button"
	role="switch"
	aria-checked={airplane}
	class="site-window -my-4 flex min-h-12 items-center gap-3 bg-raised px-4 text-base font-medium text-ink cast"
	onclick={fly}
>
	{@render plane('size-5')}
	{t.airplane}
	<span
		class="flex h-7 w-12 circle p-0.5 transition-colors motion {airplane
			? 'bg-accent'
			: 'bg-tint-2'}"
		aria-hidden="true"
	>
		<i
			class="size-6 circle bg-raised shadow-raised transition-transform motion-slow {airplane
				? 'translate-x-5'
				: ''}"
		></i>
	</span>
</button>

<div
	class="flex w-full flex-col items-center gap-4 md:flex-row md:items-end md:justify-center md:gap-8"
>
	<figure aria-label={t.yourPhone} class="m-0 flex w-full justify-center md:w-65 md:shrink-0">
		<Phone class="h-88 w-full max-w-65 md:h-125">
			{#snippet status()}
				{#if airplane}
					{@render plane('size-3.5')}
				{/if}
			{/snippet}
			<div class="flex items-center justify-between gap-2 px-4 pb-3">
				<p class="text-base font-semibold">{t.spending}</p>
				{#if airplane && unsent > 0}
					<p class="text-sm font-medium whitespace-nowrap" role="status">{shell.offline(unsent)}</p>
				{/if}
			</div>
			<ul class="flex min-h-0 flex-1 flex-col justify-end overflow-hidden bg-raised after:grow">
				{#each rows(added) as row (row.key)}
					<li
						class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-rule px-4"
					>
						<span>{row.name}</span>
						<span>{money(row.value)}</span>
					</li>
				{/each}
			</ul>
			<div class="p-3">
				<button
					type="button"
					class="h-12 w-full rounded-box bg-accent text-base font-semibold text-on-accent transition-[scale,opacity] motion hover:opacity-90 active:scale-[0.98]"
					onclick={add}
				>
					{t.addCoffee}
				</button>
			</div>
		</Phone>
	</figure>
	<figure aria-label={t.yourComputer} class="m-0 w-full max-w-xl">
		<div class="site-lid p-2.5 cast">
			<Window bare>
				<p class="bg-canvas px-3 py-2.5 font-semibold">{t.spending}</p>
				<div class="min-h-49 md:min-h-64">
					<table class="w-full border-collapse">
						<thead>
							<tr class="border-b border-rule text-left text-ink-3">
								<th scope="col" class="h-7 border-r border-rule px-3 font-medium md:h-9">
									{t.item}
								</th>
								<th scope="col" class="h-7 px-3 text-right font-medium md:h-9">{t.amount}</th>
							</tr>
						</thead>
						<tbody>
							{#each rows(synced) as row (row.key)}
								<tr
									class="border-b border-rule {row.key.startsWith('c') ? 'enter bg-selected' : ''}"
								>
									<td class="h-7 border-r border-rule px-3 md:h-9">{row.name}</td>
									<td class="h-7 px-3 text-right md:h-9">{money(row.value)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</Window>
		</div>
		<div class="site-hinge h-4" aria-hidden="true"></div>
	</figure>
</div>
<a
	class="inline-flex min-h-control items-center font-medium text-door-ink underline underline-offset-4 hover:opacity-70"
	href="{REPOSITORY}/releases/latest"
>
	{t.androidApp}
</a>
