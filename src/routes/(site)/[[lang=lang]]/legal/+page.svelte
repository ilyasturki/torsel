<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';
	import LegalPage from '#lib/site/legal/LegalPage.svelte';
	import NoticeEn from '#lib/site/legal/NoticeEn.svelte';
	import NoticeFr from '#lib/site/legal/NoticeFr.svelte';
	import Seo from '#lib/site/Seo.svelte';

	const locale = $derived(page.params.lang ?? 'en');
</script>

<Seo title={t.legal} description={t.legalDescription} path="/legal" {locale} />

<LegalPage title={t.legal} updated={t.updated} {locale}>
	{#if locale === 'fr'}
		<NoticeFr />
	{:else}
		<NoticeEn />
	{/if}
</LegalPage>
