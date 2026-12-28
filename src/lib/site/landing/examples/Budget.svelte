<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';
	import Ring from './Ring.svelte';

	let { written = false }: { written?: boolean } = $props();
</script>

<!-- `data-k` names what is both written and typed, so the loop carries it across; `data-n` only appears. -->
{#if written}
	<div class="ink ink-budget">
		<p class="ink-title"><span class="w" data-k="t">{t.budget.note}</span></p>
		{#each t.budget.noted as row, i (row[0])}
			<p>
				{#each row as cell, j (j)}<span class="w" data-k="{i}{j}">{cell}</span>{/each}
			</p>
		{/each}
		<p></p>
		<p><Doubt words={t.budget.doubt} /></p>
	</div>
{:else}
	<p class="made-name"><span class="w" data-k="t">{t.budget.name}</span></p>
	<table class="made-budget">
		<thead>
			<tr>
				{#each t.budget.columns as column (column)}<th>
						<span class="w" data-n>{column}</span>
					</th>{/each}
			</tr>
		</thead>
		<tbody>
			{#each t.budget.rows as row, i (row[0])}
				<tr>
					{#each row as cell, j (j)}
						<td>
							{#if j < 3}<span class="w" data-k="{i}{j}">{cell}</span>{:else}<span class="w" data-n>
									{cell}
								</span>{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				{#each t.budget.total as cell, i (i)}
					<td>
						{#if i === 3}<span class="w" data-answer>{cell}<Ring /></span>{:else}<span
								class="w"
								data-n
							>
								{cell}
							</span>{/if}
					</td>
				{/each}
			</tr>
		</tfoot>
	</table>
{/if}
