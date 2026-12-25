<script lang="ts">
	import { page } from '$app/state';

	import { home as words } from '#lib/i18n/home.ts';
	import { locale } from '#lib/i18n/runtime.ts';
	import { localePath } from '#lib/site/site.ts';
	import SiteFooter from '#lib/site/SiteFooter.svelte';
	import Logo from '#lib/ui/Logo.svelte';

	const missing = $derived(page.status === 404);
	const heading = $derived(missing ? words.pageMissing : words.pageBroke);
</script>

<svelte:head>
	<title>{heading} · Torsel</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="flex min-h-dvh flex-col">
	<div class="flex flex-1 flex-col px-gutter py-5 pt-safe">
		<a
			href={localePath(locale(), '/')}
			class="self-start py-3 text-ink hover:text-ink"
			aria-label={words.torselHome}
		>
			<Logo wordmark class="h-4" />
		</a>
		<main class="flex flex-1 flex-col justify-center gap-4 pb-16">
			<p class="text-display leading-none font-semibold tighter text-ink-3">{page.status}</p>
			<h1 class="text-2xl font-semibold tight">{heading}</h1>
			<p class="max-w-prose text-lg text-ink-3">
				{missing ? words.pageMissingBody : words.pageBrokeBody}
			</p>
			<div class="flex flex-wrap items-center gap-2 pt-2">
				<a
					href="/app"
					class="inline-flex h-cta items-center rounded-box bg-fill px-4 text-lg font-semibold text-on-fill transition-opacity motion hover:opacity-90"
				>
					{words.openTorsel}
				</a>
				<a
					href={localePath(locale(), '/')}
					class="inline-flex h-cta items-center rounded-box px-4 text-lg font-medium text-ink-3 transition-colors motion hover:bg-tint hover:text-ink"
				>
					{words.backHome}
				</a>
			</div>
		</main>
	</div>
	<SiteFooter locale={locale()} />
</div>
