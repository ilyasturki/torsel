<script lang="ts">
	import { DEFAULT_SERVER, apiBase } from '#lib/client/api.ts';
	import type { ConnectedApp, PublicToken } from '#lib/client/auth.ts';
	import { authConfig, listConnectedApps, listTokens } from '#lib/client/auth.ts';
	import { reach } from '#lib/client/reach.ts';
	import { sync } from '#lib/client/sync.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import AppsSheet, { type AppTab } from '#lib/views/AppsSheet.svelte';

	let { tab = $bindable() }: { tab: AppTab | null } = $props();

	let tokens = $state<PublicToken[]>([]);
	let apps = $state<ConnectedApp[]>([]);
	let oauth = $state(false);
	let offline = $state(false);
	const open = $derived(tab !== null);
	const base = apiBase() ?? DEFAULT_SERVER;

	$effect(() => {
		if (!open) return;
		return reach(
			() => Promise.all([listTokens(), listConnectedApps(), authConfig()]),
			([all, granted, config]) => {
				offline = false;
				tokens = all.filter((token) => token.kind === 'api');
				apps = granted;
				oauth = config.oauth;
			},
			(lost) => {
				offline = lost;
			},
			'sign_in'
		);
	});
</script>

<AppsSheet
	bind:tab
	bind:tokens
	bind:apps
	server={sync.movedTo ?? base}
	docs="{base}/docs/api"
	{oauth}
	reachable
	unreached={offline ? common.offline : null}
/>
