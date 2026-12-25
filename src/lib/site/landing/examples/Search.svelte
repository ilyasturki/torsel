<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';

	let { written = false }: { written?: boolean } = $props();
</script>

{#if written}
	<div class="ink ink-search">
		<p class="ink-title">{t.search.note}</p>
		{#each t.search.noted as [name, state], i (name)}
			<p class={[i === 3 && 'ink-struck']}><span>{name}</span><span>{state}</span></p>
		{/each}
		<p></p>
		<Doubt words={t.search.doubt} />
	</div>
{:else}
	<p class="made-name">{t.search.name}</p>
	<div class="made-search">
		{#each t.search.groups as [state, count], group (state)}
			<p class="made-group"><b>{state}</b> {count}</p>
			{#each t.search.rows.filter((row) => row[0] === String(group)) as [, name, role, chase] (name)}
				<p class="made-row"><b>{name}</b> <span>{role}</span> <strong>{chase}</strong></p>
			{/each}
		{/each}
	</div>
{/if}
