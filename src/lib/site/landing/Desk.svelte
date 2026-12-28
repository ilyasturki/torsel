<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import { DARK, picture } from './pictures.ts';
	import Themed from './Themed.svelte';

	const APPS = ['demander', 'plantes', 'budget'] as const;

	const locale = $derived(page.params.lang ?? 'en');
	let shown = $state(0);
	let mark = $state<{ left: number; width: number }>();
	const tabs: HTMLButtonElement[] = [];

	// On a phone, the parts of the capture that say what the title says, cut out of it at 1200 units wide.
	const [name, rest] = $derived(
		locale === 'fr'
			? [
					[62, 48, 189, 382],
					[600, 48, 220, 382]
				]
			: [
					[62, 48, 148, 382],
					[541, 48, 190, 382]
				]
	);

	function place(i: number): void {
		mark = { left: tabs[i].offsetLeft, width: tabs[i].offsetWidth };
	}

	function underline(list: HTMLElement): { destroy: () => void } {
		const sized = new ResizeObserver(() => place(shown));
		for (const el of [list, ...tabs]) sized.observe(el);
		return { destroy: () => sized.disconnect() };
	}

	function show(i: number): void {
		shown = i;
		place(i);
	}
</script>

{#snippet crop(source: string, full: number, [x, y, w, h]: number[], grow?: number)}
	<div
		class="landing-crop"
		style:aspect-ratio="{w}/{h}"
		style:flex-grow={grow}
		style:flex-basis={grow ? '0' : null}
	>
		<picture>
			<source media={DARK} srcset={picture(`${source}-dark`)} />
			<img
				src={picture(`${source}-light`)}
				alt=""
				loading="lazy"
				style:width="{(full / w) * 100}%"
				style:left="{(-x / w) * 100}%"
				style:top="{(-y / h) * 100}%"
			/>
		</picture>
	</div>
{/snippet}

<section class="landing-desk" aria-labelledby="landing-desk">
	<h2 id="landing-desk">{t.deskTitles[shown]}</h2>
	<div
		class={['landing-tabs', mark && 'landing-marked']}
		role="group"
		aria-label={t.desk}
		use:underline
	>
		{#each t.deskTabs as tab, i (tab)}
			<button type="button" bind:this={tabs[i]} aria-pressed={shown === i} onclick={() => show(i)}>
				{tab}
			</button>
		{/each}
		{#if mark}<i style:left="{mark.left}px" style:width="{mark.width}px"></i>{/if}
	</div>
	<div class="landing-window">
		{#key shown}
			<div class="landing-wide">
				<Themed
					light="desk-{locale}-{APPS[shown]}-light"
					dark="desk-{locale}-{APPS[shown]}-dark"
					width={2400}
					height={1200}
					alt={t.deskAlts[shown]}
				/>
			</div>
			<div class="landing-near" role="img" aria-label={t.deskAlts[shown]}>
				{#if shown === 0}
					{@const works = `desk-${locale}-demander`}
					{@render crop(works, 1200, [14, 4, name[2] + rest[2], 42])}
					<div class="landing-two">
						{@render crop(works, 1200, name, name[2])}
						{@render crop(works, 1200, rest, rest[2])}
					</div>
				{:else if shown === 1}
					{@render crop(`desk-${locale}-plantes`, 1200, [342, 54, 472, 246])}
					{@render crop(`desk-${locale}-plantes`, 1200, [838, 92, 334, 164])}
				{:else}
					{@render crop(`hand-${locale}-budget`, 720, [0, 105, 720, 850])}
				{/if}
			</div>
		{/key}
	</div>
</section>
