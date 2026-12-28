<script lang="ts">
	import { page } from '$app/state';

	import { LOGIN } from '#lib/client/paths.ts';
	import { LANG_COOKIE, type Locale } from '#lib/i18n/locale.ts';
	import { site as t } from '#lib/i18n/site.ts';

	import {
		LEGAL_NAME,
		LEGAL_REGISTRATION,
		REPOSITORY,
		STUDIO,
		basePath,
		localePath
	} from './site.ts';

	// An unknown address matches no route, so it has no `lang` parameter: the error page says.
	let { locale = page.params.lang ?? 'en' }: { locale?: Locale } = $props();
	const other = $derived(locale === 'fr' ? 'en' : 'fr');
	// `?lang=` keeps the choice: `/` would otherwise send a French browser back to `/fr`.
	const twin = $derived(
		`${localePath(other, page.error ? '/' : basePath(page.url.pathname))}?${LANG_COOKIE}=${other}`
	);
	const landing = $derived(page.route.id === '/(site)/[[lang=lang]]');

	const item =
		'inline-flex min-h-control min-w-control items-center justify-center transition-colors motion hover:text-door-ink';
</script>

<footer
	class="relative z-10 mx-auto flex w-full max-w-page-gapped flex-wrap items-center justify-between gap-x-5 gap-y-1 px-gutter py-4 text-sm text-door-ink-soft"
>
	<span>{LEGAL_NAME}, {LEGAL_REGISTRATION}. {t.licensed}</span>
	<nav class="flex flex-wrap gap-x-2" aria-label={t.footerNav}>
		{#if !landing}
			<a class={item} href={LOGIN}>{t.signIn}</a>
		{/if}
		<a class={item} href={REPOSITORY} rel="me">{t.github}</a>
		<a class={item} href="/llms.txt">{t.llms}</a>
		<a class={item} href={localePath(locale, '/docs/api')}>{t.api}</a>
		<a class={item} href={localePath(locale, '/privacy')}>{t.privacy}</a>
		<a class={item} href={localePath(locale, '/terms')}>{t.terms}</a>
		<a class={item} href={localePath(locale, '/legal')}>{t.legal}</a>
		<a class={item} href={STUDIO} rel="author">T2D Studio</a>
		<a class={item} href={twin} hreflang={other} lang={other} data-sveltekit-reload>
			{t.otherLanguage}
		</a>
	</nav>
</footer>
