<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import Actions from './Actions.svelte';
	import Door from './Door.svelte';
	import Budget from './examples/Budget.svelte';
	import Habits from './examples/Habits.svelte';
	import Search from './examples/Search.svelte';
	import Workouts from './examples/Workouts.svelte';
	import handwriting from './fonts/over-the-rainbow.woff2?url';

	const locale = $derived(page.params.lang ?? 'en');
	const examples = $derived([
		{ words: t.budget, Example: Budget },
		{ words: t.habits, Example: Habits },
		{ words: t.workouts, Example: Workouts },
		{ words: t.search, Example: Search }
	]);

	let away = $state(false);

	function rest(scene: HTMLElement): { destroy: () => void } {
		const seen = new IntersectionObserver(([entry]) => (away = !entry.isIntersecting));
		seen.observe(scene);
		return { destroy: () => seen.disconnect() };
	}
</script>

<svelte:head>
	<link rel="preload" href={handwriting} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<section class={['landing-hero', away && 'landing-away']} aria-labelledby="landing-title" use:rest>
	<Door name="scene" />
	<h1 id="landing-title">
		{#each t.headline as part, i (i)}<span>{part}</span>{' '}{/each}
	</h1>
	<div class="landing-row">
		<div class="landing-ask" aria-hidden="true">
			{#each examples as { words }, i (words.ask)}
				<p style:--turn={i}><span>{words.ask}</span></p>
			{/each}
		</div>
		<Actions />
	</div>
	<ul class="sr-only" aria-label={t.examples}>
		{#each examples as { words } (words.ask)}
			<li>{words.ask}. {words.result}</li>
		{/each}
	</ul>
	<div class="landing-sheet" aria-hidden="true">
		{#each examples as { words, Example }, i (words.ask)}
			<div class="landing-made" style:--turn={i}><div><Example {locale} /></div></div>
			<div class="landing-note" style:--turn={i}><div><Example {locale} written /></div></div>
		{/each}
		<div class="landing-edge"></div>
	</div>
</section>
