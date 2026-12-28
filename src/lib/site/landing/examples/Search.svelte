<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';
	import Ring from './Ring.svelte';

	let { written = false }: { written?: boolean } = $props();

	// The order they were written down in, not the table's: the refused one stays last, struck.
	const NOTED = [1, 2, 0, 3];
</script>

{#if written}
	<div class="ink ink-search">
		<p class="ink-title">
			<span class="w" data-k="t">{t.search.note}</span><Doubt words={t.search.doubt} />
		</p>
		{#each NOTED.map((i) => t.search.noted[i]) as [name, state], i (name)}
			<p class={[i === 3 && 'ink-struck']}>
				<span class="w" data-k={name}>{name}</span><span class="w" data-k="c{name}">{state}</span>
				{#if i === 3}<i class="strike"></i>{/if}
			</p>
		{/each}
	</div>
{:else}
	<p class="made-name"><span class="w" data-k="t">{t.search.name}</span></p>
	<div class="made-search">
		{#each t.search.groups as [state, count], group (state)}
			<p class="made-group">
				<b class="w" data-n>{state}</b> <span class="w" data-n>{count}</span>
			</p>
			{#each t.search.rows.filter((row) => row[0] === String(group)) as [, name, role, chase], i (name)}
				<p class="made-row">
					<b><span class="w" data-k={name}>{name}</span></b>
					<span class="made-role"><span class="w" data-n>{role}</span></span>
					<strong>
						{#if group === 0 && i === 0}
							<span class="w" data-answer>{chase}<Ring /></span>
						{:else if chase}
							<span class="w" data-k="c{name}">{chase}</span>
						{/if}
					</strong>
				</p>
			{/each}
		{/each}
	</div>
{/if}
