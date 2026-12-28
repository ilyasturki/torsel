<script lang="ts">
	import { onMount } from 'svelte';

	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';

	import { leftAnotherAccount } from '#lib/client/sync.svelte.ts';
	import { login as words } from '#lib/i18n/login.ts';

	// The home, with the sign-in sheet the layout opens over it at this address.
	import Home from '../+page.svelte';

	const left = leftAnotherAccount();

	onMount(() => {
		if (page.url.searchParams.has('error')) {
			const clean = new URL(page.url.href);
			clean.searchParams.delete('error');
			replaceState(clean, {});
		}
	});
</script>

<svelte:head>
	<title>{words.title}</title>
</svelte:head>

{#if !left}<Home />{/if}
