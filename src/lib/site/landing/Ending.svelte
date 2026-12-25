<script lang="ts">
	import { HOME } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';

	import { DARK, PHONE, picture } from './pictures.ts';
</script>

<section class="site-ending relative z-10 flex flex-col items-center" aria-labelledby="landing-end">
	<picture class="site-ending-photo" aria-hidden="true">
		<source media="{PHONE} and {DARK}" srcset={picture('end-phone-night')} />
		<source media={PHONE} srcset={picture('end-phone-day')} />
		<source media={DARK} srcset={picture('end-desktop-night')} />
		<img src={picture('end-desktop-day')} alt="" loading="lazy" />
	</picture>
	<h2
		id="landing-end"
		class="max-w-headline px-gutter text-center text-scene font-medium tighter text-balance text-door-ink"
	>
		{t.endTitle}
	</h2>
	<a class="site-cta mt-7" href={HOME}>{t.heroStart}</a>
</section>
