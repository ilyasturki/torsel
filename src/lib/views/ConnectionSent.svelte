<script lang="ts">
	import { sentUrl } from '#lib/core/connector.ts';
	import type { Connector, Sample } from '#lib/core/connector.ts';
	import { connections as words } from '#lib/i18n/connections.ts';

	import ConnectionResults from './ConnectionResults.svelte';

	let { connector, results }: { connector: Connector; results: Sample[] } = $props();

	const sent = $derived(sentUrl(connector.url, connector.example ?? '…'));
</script>

<p class="font-medium break-all">{connector.host}</p>
<p class="text-sm break-all text-ink-3">
	{words.sends}
	<span class="font-mono">{sent}</span>
	{#if connector.auth.kind !== 'none'}
		<span class="font-mono">+ {connector.auth.name ?? words.kinds.bearer}</span>
	{/if}
</p>
<ConnectionResults {results} />
