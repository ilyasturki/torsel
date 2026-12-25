<script lang="ts">
	import '#lib/site/landing/landing.css';

	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';
	import Claude from '#lib/site/landing/Claude.svelte';
	import Desk from '#lib/site/landing/Desk.svelte';
	import Ending from '#lib/site/landing/Ending.svelte';
	import Hero from '#lib/site/landing/Hero.svelte';
	import Pocket from '#lib/site/landing/Pocket.svelte';
	import { structuredDataTag } from '#lib/site/seo.ts';
	import Seo from '#lib/site/Seo.svelte';

	const locale = $derived(page.params.lang ?? 'en');
</script>

<Seo title={t.pageTitle} description={t.description} path="/" {locale} />

<svelte:head>
	{@html structuredDataTag()}
</svelte:head>

<main class="landing">
	<Hero />
	<Desk />
	<Claude />
	<Pocket />
	<Ending />
</main>
