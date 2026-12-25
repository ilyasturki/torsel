<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';
	import AskList from '#lib/site/landing/AskList.svelte';
	import Assistants from '#lib/site/landing/Assistants.svelte';
	import Ending from '#lib/site/landing/Ending.svelte';
	import GoalChart from '#lib/site/landing/GoalChart.svelte';
	import Hero from '#lib/site/landing/Hero.svelte';
	import Offline from '#lib/site/landing/Offline.svelte';
	import Scene from '#lib/site/landing/Scene.svelte';
	import TapLog from '#lib/site/landing/TapLog.svelte';
	import Together from '#lib/site/landing/Together.svelte';
	import { structuredDataTag } from '#lib/site/seo.ts';
	import Seo from '#lib/site/Seo.svelte';
	import { SITE_NAME } from '#lib/site/site.ts';

	const locale = $derived(page.params.lang ?? 'en');
</script>

<Seo title={SITE_NAME} description={t.description} path="/" {locale} />

<svelte:head>
	{@html structuredDataTag()}
</svelte:head>

<main>
	<Hero />
	<Scene id="landing-ask" title={t.askTitle}><AskList /></Scene>
	<Scene id="landing-log" title={t.logTitle}><TapLog /></Scene>
	<Scene id="landing-goal" title={t.goalTitle}><GoalChart /></Scene>
	<Scene id="landing-offline" title={t.offlineTitle}><Offline /></Scene>
	<Scene id="landing-share" title={t.shareTitle}><Together /></Scene>
	<Scene id="landing-assistants" title={t.assistantTitle}><Assistants /></Scene>
	<Ending />
</main>
