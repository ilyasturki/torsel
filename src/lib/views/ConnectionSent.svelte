<script lang="ts">
	import { QUERY_SLOT, sentValues } from '#lib/core/connector.ts';
	import type { Connector, Sample } from '#lib/core/connector.ts';
	import { connections as words } from '#lib/i18n/connections.ts';

	import ConnectionResults from './ConnectionResults.svelte';

	let { connector, results }: { connector: Connector; results: Sample[] } = $props();

	// What goes along whatever is typed: an address or a body can hold anything, so it is shown.
	const fixed = $derived(
		sentValues(connector)
			.filter(([, value]) => value !== QUERY_SLOT)
			.map(([name, value]) => `${name} ${value.replaceAll(QUERY_SLOT, '…')}`)
	);
</script>

<p class="break-words">{words.sends(connector.host, connector.auth.kind !== 'none')}</p>
{#if fixed.length > 0}
	<p class="text-sm break-all text-ink-3">{words.along(fixed.join(', '))}</p>
{/if}
<ConnectionResults {results} />
