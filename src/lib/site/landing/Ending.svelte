<script lang="ts">
	import { page } from '$app/state';

	import { HOME } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';

	import Door from './Door.svelte';

	const locale = $derived(page.params.lang ?? 'en');
</script>

<section class="landing-end" aria-labelledby="landing-end">
	<Door name="end-{locale}" alt={t.endAlt} lazy />
	<h2 id="landing-end">{t.endTitle}</h2>
	<a class="landing-go" href={HOME}>{t.tryIt}</a>
</section>
