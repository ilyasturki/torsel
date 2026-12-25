<script lang="ts">
	import { onMount } from 'svelte';

	import { page } from '$app/state';

	import { HOME, LOGIN } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';
	import Logo from '#lib/ui/Logo.svelte';

	import { REPOSITORY, localePath } from './site.ts';

	let { floating = false }: { floating?: boolean } = $props();

	const locale = $derived(page.params.lang ?? 'en');

	let scrolled = $state(0);
	let screen = $state(0);
	const hidden = $derived(floating && scrolled <= screen * 0.85);

	// The page renders signed out and learns the session after hydration.
	let signedIn = $state(false);

	onMount(() => {
		fetch('/api/auth/session')
			.then((response) => (response.ok ? response.json() : { user: null }))
			.then((session: { user: unknown }) => (signedIn = session.user !== null))
			.catch(() => undefined);
	});

	const quiet =
		'inline-flex h-control items-center rounded-box px-3 font-medium text-door-ink-soft transition-colors motion hover:bg-tint-2 hover:text-door-ink';
</script>

<svelte:window bind:scrollY={scrolled} bind:innerHeight={screen} />

<!-- The app header's geometry, so the mark and the buttons hold still when the app opens. -->
<header
	class="inset-x-0 top-0 z-20 bg-door/85 pt-safe shadow-raised backdrop-blur-glass transition-[translate,visibility] motion-slow {floating
		? 'fixed'
		: 'relative'} {hidden ? 'invisible -translate-y-full' : ''}"
>
	<div class="flex min-h-13 items-center justify-between gap-3 px-gutter py-2.5 max-sm:pr-2">
		<a
			href={localePath(locale, '/')}
			class="inline-flex h-control items-center text-door-ink transition-opacity motion hover:opacity-70"
			aria-label={t.home}
		>
			<Logo wordmark class="h-4" />
		</a>
		<nav class="flex items-center gap-1" aria-label={t.siteNav}>
			<a href={REPOSITORY} class="{quiet} max-sm:hidden" rel="me">{t.github}</a>
			{#if !signedIn}
				<a href={LOGIN} class={quiet}>{t.signIn}</a>
			{/if}
			<a
				href={HOME}
				class="site-lamp inline-flex h-control items-center px-3 font-semibold transition-colors motion"
			>
				{signedIn ? t.open : t.start}
			</a>
		</nav>
	</div>
</header>
