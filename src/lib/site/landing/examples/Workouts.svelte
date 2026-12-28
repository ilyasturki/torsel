<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';
	import Ring from './Ring.svelte';

	import { decimal } from '../figures.ts';

	let { written = false, locale }: { written?: boolean; locale: string } = $props();

	const KILOS = [60, 62.5, 65, 65, 70, 72.5, 72.5, 77.5, 80];
	const DATED = [0, 4, 8];
	const LOW = 55;
	const HIGH = 85;
	const height = (kilos: number): number => ((HIGH - kilos) / (HIGH - LOW)) * 100;
	const across = (i: number): number => (i / (KILOS.length - 1)) * 100;
	const line = KILOS.map((kilos, i) => `${across(i)} ${height(kilos)}`);
</script>

{#if written}
	<div class="ink ink-workouts">
		<p class="ink-title"><span class="w" data-k="t">{t.workouts.note}</span></p>
		<p><Doubt words={t.workouts.doubt} /></p>
		<p></p>
		<div class="series">
			{#each KILOS as kilos, i (i)}<span class="w" data-k="p{i}">
					{decimal(kilos, locale)}
				</span>{/each}
		</div>
		<div class="series series-dates">
			{#each DATED as i (i)}<span class="w" data-k="d{i}">{t.workouts.noted[i]}</span>{/each}
		</div>
	</div>
{:else}
	<p class="made-name"><span class="w" data-k="t">{t.workouts.name}</span></p>
	<p class="made-best">
		<b><span class="w" data-answer>{t.workouts.best}<Ring /></span></b>
		<span class="w made-gain" data-n>{t.workouts.gain}</span>
	</p>
	<div class="made-chart">
		{#each [60, 70, 80] as kilos (kilos)}
			<i style:top="{height(kilos)}%"><span>{kilos}</span></i>
		{/each}
		<svg data-line viewBox="0 0 100 100" preserveAspectRatio="none">
			<path class="made-area" d="M0 100L{line.join('L')}L100 100Z" />
			<path class="made-line" d="M{line.join('L')}" />
		</svg>
		{#each KILOS as kilos, i (i)}
			<b class="w" data-k="p{i}" style:top="{height(kilos)}%" style:left="{across(i)}%"></b>
		{/each}
	</div>
	<p class="made-dates">
		{#each DATED as i (i)}<span class="w" data-k="d{i}">{t.workouts.noted[i]}</span>{/each}
	</p>
{/if}
