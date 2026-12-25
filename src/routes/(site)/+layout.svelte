<script lang="ts">
	import font from '@fontsource-variable/funnel-sans/files/funnel-sans-latin-wght-normal.woff2?url';

	import { page } from '$app/state';

	import { DARK, picture } from '#lib/site/landing/pictures.ts';
	import SiteFooter from '#lib/site/SiteFooter.svelte';
	import SiteHeader from '#lib/site/SiteHeader.svelte';

	let { children } = $props();

	// The landing's first screen holds only the mark: its header comes once that screen is gone.
	const landing = $derived(page.route.id === '/(site)/[[lang=lang]]');
</script>

<svelte:head>
	<!-- The headline sets its lines in this face: arriving late, it reflows the first screen. -->
	<link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
	<!-- The sky of the first screen, then the door of the other pages. -->
	<meta
		name="theme-color"
		content={landing ? '#a5b2c1' : '#d3d6da'}
		media="(prefers-color-scheme: light)"
	/>
	<meta name="theme-color" content="#04122a" media="(prefers-color-scheme: dark)" />
</svelte:head>

<!-- A full navigation out: the app's styles and storage start from their own load. -->
<div class="site flex min-h-dvh flex-col pb-safe text-door-ink" data-sveltekit-reload>
	<SiteHeader floating={landing} />
	{#if landing}
		{@render children()}
	{:else}
		<div class="relative z-0 flex-1">
			<picture class="site-light bottom-auto! h-dvh" aria-hidden="true">
				<source media={DARK} srcset={picture('door-night')} />
				<img src={picture('door-day')} alt="" />
			</picture>
			<div class="mx-auto w-full max-w-page-gapped px-2 py-16 max-lg:px-1.5 max-lg:py-12">
				{@render children()}
			</div>
		</div>
	{/if}
	<SiteFooter />
</div>
