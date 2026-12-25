<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';

	import { decimal } from '../figures.ts';

	let { written = false, locale }: { written?: boolean; locale: string } = $props();

	const KILOS = [60, 62.5, 65, 65, 70, 72.5, 72.5, 77.5, 80];
	const LOW = 55;
	const HIGH = 85;
	const height = (kilos: number): number => ((HIGH - kilos) / (HIGH - LOW)) * 100;
	const line = KILOS.map((kilos, i) => `${(i / (KILOS.length - 1)) * 100} ${height(kilos)}`);
</script>

{#if written}
	<div class="ink ink-workouts">
		<p class="ink-title">{t.workouts.note}</p>
		<div>
			{#each t.workouts.noted as day, i (day)}
				<p><span>{day}</span><span>{decimal(KILOS[i], locale)}</span></p>
			{/each}
			<Doubt words={t.workouts.doubt} />
		</div>
	</div>
{:else}
	<p class="made-name">{t.workouts.name}</p>
	<p class="made-best"><b>{t.workouts.best}</b> <span>{t.workouts.gain}</span></p>
	<div class="made-chart">
		{#each [60, 70, 80] as kilos (kilos)}
			<i style:top="{height(kilos)}%"><span>{kilos}</span></i>
		{/each}
		<svg viewBox="0 0 100 100" preserveAspectRatio="none">
			<path class="made-area" d="M0 100L{line.join('L')}L100 100Z" />
			<path class="made-line" d="M{line.join('L')}" />
		</svg>
		<b style:top="{height(KILOS.at(-1) ?? HIGH)}%"></b>
	</div>
	<p class="made-dates">
		{#each [0, 4, 8] as i (i)}<span>{t.workouts.noted[i]}</span>{/each}
	</p>
{/if}
