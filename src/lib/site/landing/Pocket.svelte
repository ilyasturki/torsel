<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import Themed from './Themed.svelte';

	const SCREENS = ['pieces', 'saisie', 'budget'];

	const locale = $derived(page.params.lang ?? 'en');
</script>

<section class="landing-pocket" aria-labelledby="landing-pocket">
	<h2 id="landing-pocket">{t.pocketTitle}</h2>
	<div class="landing-phones">
		{#each SCREENS as screen, i (screen)}
			<div class="landing-phone">
				<Themed light="phone-day" dark="phone-night" width={1100} height={1747} alt="" />
				<div class="landing-screen">
					<span aria-hidden="true">9:41</span>
					<svg viewBox="0 0 72 14" aria-hidden="true">
						<path
							d="M0 9h3v4H0zM5 6.500h3V13H5zM10 3.500h3V13h-3zM15 1h3v12h-3zM32 13l-3-3.500a4.500 4.500 0 0 1 6 0zM24.500 5.300a11 11 0 0 1 15 0l-1.700 1.900a8.500 8.500 0 0 0-11.600 0z"
						/><rect x="46" y="1" width="23" height="12" rx="3.500" /><path
							d="M70.200 5v4a2 2 0 0 0 0-4z"
						/>
					</svg>
					<Themed
						light="hand-{locale}-{screen}-light"
						dark="hand-{locale}-{screen}-dark"
						width={800}
						height={1732}
						alt={t.pocketAlts[i]}
					/>
				</div>
			</div>
		{/each}
	</div>
</section>
