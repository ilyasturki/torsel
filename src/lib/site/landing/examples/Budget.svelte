<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';

	let { written = false }: { written?: boolean } = $props();
</script>

{#if written}
	<div class="ink ink-budget">
		<p class="ink-title">{t.budget.note}</p>
		{#each t.budget.noted as [name, planned, spent] (name)}
			<p><span>{name}</span><span>{planned}</span><span>{spent}</span></p>
		{/each}
		<p></p>
		<Doubt words={t.budget.doubt} />
	</div>
{:else}
	<p class="made-name">{t.budget.name}</p>
	<table class="made-budget">
		<thead>
			<tr>
				{#each t.budget.columns as column (column)}<th>{column}</th>{/each}
			</tr>
		</thead>
		<tbody>
			{#each t.budget.rows as row (row[0])}
				<tr>
					{#each row as cell, i (i)}<td>{cell}</td>{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				{#each t.budget.total as cell, i (i)}<td>{cell}</td>{/each}
			</tr>
		</tfoot>
	</table>
{/if}
