<script lang="ts">
	import type { Sample } from '#lib/core/connector.ts';

	let { results }: { results: Sample[] } = $props();
</script>

<ul class="flex flex-col gap-1">
	{#each results as result, index (index)}
		<li class="bg-surface rounded-box px-2 py-1">
			<p class="break-words">{result.title}</p>
			{#if result.subtitle}<p class="text-sm break-words text-ink-2">{result.subtitle}</p>{/if}
			{#each Object.entries(result.values) as [name, value] (name)}
				<p class="text-sm break-all text-ink-2">{name}: {value}</p>
			{/each}
		</li>
	{/each}
</ul>
