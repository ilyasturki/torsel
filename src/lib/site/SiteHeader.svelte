<script lang="ts">
	import { onMount } from 'svelte';

	import { page } from '$app/state';

	import { HOME, LOGIN } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';
	import Logo from '#lib/ui/Logo.svelte';

	import { REPOSITORY, localePath } from './site.ts';

	let { over = false }: { over?: boolean } = $props();

	const locale = $derived(page.params.lang ?? 'en');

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

<!-- The app header's height and right edge, so nothing jumps when the app opens. -->
<header
	class="inset-x-0 top-0 z-20 pt-safe {over ? 'absolute' : 'relative bg-door/85 shadow-raised'}"
>
	<div class="flex items-center justify-between gap-3 px-gutter pt-2 pb-3 sm:pt-3">
		<a
			href={localePath(locale, '/')}
			class="inline-flex h-control items-center text-door-ink transition-opacity motion hover:opacity-70"
			aria-label={t.home}
		>
			<Logo wordmark class="h-4" />
		</a>
		<nav class="flex items-center gap-1" aria-label={t.siteNav}>
			{#if !over}
				<a href={REPOSITORY} class="{quiet} max-sm:hidden" rel="me">{t.github}</a>
			{/if}
			{#if over}
				<a
					href={signedIn ? HOME : LOGIN}
					class="inline-flex h-control items-center px-3 font-medium text-door-ink underline decoration-transparent underline-offset-4 transition-colors motion hover:decoration-current active:opacity-70"
				>
					{signedIn ? t.open : t.signIn}
				</a>
			{:else}
				{#if !signedIn}
					<a href={LOGIN} class={quiet}>{t.signIn}</a>
				{/if}
				<a
					href={HOME}
					class="site-lamp inline-flex h-control items-center px-3 font-semibold transition-colors motion"
				>
					{signedIn ? t.open : t.start}
				</a>
			{/if}
		</nav>
	</div>
</header>
