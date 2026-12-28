<script lang="ts">
	import { flushSync } from 'svelte';

	import { page } from '$app/state';

	import { HOME } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';

	import Door from './Door.svelte';
	import Budget from './examples/Budget.svelte';
	import Habits from './examples/Habits.svelte';
	import Ring from './examples/Ring.svelte';
	import Search from './examples/Search.svelte';
	import Workouts from './examples/Workouts.svelte';
	import handwriting from './fonts/over-the-rainbow.woff2?url';
	import { loop } from './loop.ts';

	const locale = $derived(page.params.lang ?? 'en');
	const examples = $derived([
		{ words: t.budget, Example: Budget },
		{ words: t.habits, Example: Habits },
		{ words: t.workouts, Example: Workouts },
		{ words: t.search, Example: Search }
	]);

	let made = 0;
	let turns = $state.raw([{ n: made, i: 0 }]);
	const said = $derived(turns[turns.length - 1]);

	function turn(i: number, alone: boolean): HTMLElement {
		const next = { n: ++made, i };
		turns = alone ? [next] : [...turns, next];
		flushSync();
		return document.querySelector(`[data-turn="${next.n}"]`) as HTMLElement;
	}

	function drop(gone: Element): void {
		turns = turns.filter(({ n }) => String(n) !== gone.getAttribute('data-turn'));
	}
</script>

<svelte:head>
	<link rel="preload" href={handwriting} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<section class="landing-hero" aria-labelledby="landing-title" use:loop={{ count: 4, turn, drop }}>
	<Door name="scene" />
	<h1 id="landing-title">
		{#each t.headline as part, i (i)}<span>{part}</span>{' '}{/each}
	</h1>
	<div class="landing-row">
		<a class="landing-try" href={HOME}>
			<span class="landing-ask" aria-hidden="true">
				{#key said.n}
					<span class="landing-says"><span><em>{examples[said.i].words.ask}</em></span></span>
				{/key}
			</span>
			<span class="landing-go">{t.tryIt}</span>
		</a>
	</div>
	<ul class="sr-only" aria-label={t.examples}>
		{#each examples as { words } (words.ask)}
			<li>{words.ask}. {words.result}</li>
		{/each}
	</ul>
	<div class="landing-sheet" aria-hidden="true">
		{#each turns as { n, i } (n)}
			{@const { Example } = examples[i]}
			<div class="turn" data-turn={n}>
				<div class="landing-made"><div><Example {locale} /></div></div>
				<div class="landing-note">
					<i class="rules"></i>
					<div><Example {locale} written /></div>
				</div>
				<Ring />
			</div>
		{/each}
	</div>
</section>
