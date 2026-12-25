<script lang="ts">
	import { page } from '$app/state';

	import { HOME } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';
	import Logo from '#lib/ui/Logo.svelte';

	import { localePath } from '../site.ts';
	import { DARK, PHONE, picture } from './pictures.ts';

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');
</script>

<section class="site-hero text-door-ink" aria-labelledby="landing-title">
	<!-- Two layers: the unlit fridge shows at once, then the light comes on. -->
	<div class="site-hero-photo">
		<picture aria-hidden="true">
			<source media="{PHONE} and {DARK}" srcset={picture(`${locale}-phone-night-unlit`)} />
			<source media={PHONE} srcset={picture(`${locale}-phone-day-unlit`)} />
			<source media={DARK} srcset={picture(`${locale}-desktop-night-unlit`)} />
			<img src={picture(`${locale}-desktop-day-unlit`)} fetchpriority="high" alt="" />
		</picture>
		<picture>
			<source media="{PHONE} and {DARK}" srcset={picture(`${locale}-phone-night`)} />
			<source media={PHONE} srcset={picture(`${locale}-phone-day`)} />
			<source media={DARK} srcset={picture(`${locale}-desktop-night`)} />
			<img class="site-hero-lit" src={picture(`${locale}-desktop-day`)} alt={t.heroAlt} />
		</picture>
	</div>
	<a class="site-hero-logo" href={localePath(locale, '/')} aria-label={t.home}>
		<Logo wordmark class="h-5" />
	</a>
	<div class="site-hero-message">
		<h1 id="landing-title" class="site-hero-title">{t.headline}</h1>
		<p class="site-hero-lead text-door-ink-soft">{t.lead}</p>
		<a class="site-cta max-portrait:mt-5.5 mt-6.5" href={HOME}>{t.heroStart}</a>
	</div>
</section>
