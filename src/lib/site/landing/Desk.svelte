<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import Themed from './Themed.svelte';

	const APPS = ['demander', 'plantes', 'budget'];

	const locale = $derived(page.params.lang ?? 'en');
	let shown = $state(0);
</script>

<section class="landing-desk" aria-labelledby="landing-desk">
	<h2 id="landing-desk">{t.deskTitles[shown]}</h2>
	<div class="landing-tabs" role="group" aria-label={t.desk}>
		{#each t.deskTabs as tab, i (tab)}
			<button type="button" aria-pressed={shown === i} onclick={() => (shown = i)}>{tab}</button>
		{/each}
	</div>
	<div class="landing-window">
		{#key shown}
			<Themed
				light="desk-{locale}-{APPS[shown]}-light"
				dark="desk-{locale}-{APPS[shown]}-dark"
				width={2400}
				height={1200}
				alt={t.deskAlts[shown]}
			/>
		{/key}
	</div>
</section>
