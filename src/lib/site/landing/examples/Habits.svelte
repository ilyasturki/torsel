<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	import Doubt from './Doubt.svelte';
	import Ring from './Ring.svelte';

	let { written = false }: { written?: boolean } = $props();

	const DONE = ['1101', '1110', '1101', '1111', '0101', '1110', '1101'];
</script>

{#if written}
	<div class="ink ink-habits">
		<p>
			<span></span>{#each t.habits.noted as habit, j (habit)}<span class="w" data-k="h{j}">
					{habit}
				</span>{/each}
		</p>
		{#each t.habits.days as day, i (day)}
			<p>
				<span class="w" data-k="d{i}">{day}</span>
				{#each DONE[i] as done, j (j)}
					<span>
						{#if done === '1'}
							<span class="w" data-k="{i}{j}">
								<svg viewBox="0 0 20 20">
									<path
										d="M3 11.5c2 1.600 3.200 3.400 4.300 5.500C9.300 11 12.600 6.300 18 2.500"
									/>
								</svg>
							</span>
						{/if}
					</span>
				{/each}
			</p>
		{/each}
		<p><Doubt words={t.habits.doubt} /></p>
	</div>
{:else}
	<table class="made-habits">
		<thead>
			<tr>
				<th><span class="w" data-n>{t.habits.day}</span></th>
				{#each t.habits.columns as column, j (column)}<th>
						<span class="w" data-k="h{j}">{column}</span>
					</th>{/each}
			</tr>
		</thead>
		<tbody>
			{#each t.habits.days as day, i (day)}
				<tr>
					<td><span class="w" data-k="d{i}">{day}</span></td>
					{#each DONE[i] as done, j (j)}
						<td>
							{#if done === '1'}
								<span class="w made-check made-checked" data-k="{i}{j}">
									<svg viewBox="0 0 16 16"><path d="m4 8.300 2.800 2.800L12.200 5.500" /></svg>
								</span>
							{:else}
								<span class="w made-check" data-n></span>
							{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<td><span class="w" data-n>{t.habits.checked}</span></td>
				{#each t.habits.shares as share, i (i)}
					<td>
						{#if i === 2}<span class="w" data-answer>{share}<Ring /></span>{:else}<span
								class="w"
								data-n
							>
								{share}
							</span>{/if}
					</td>
				{/each}
			</tr>
		</tfoot>
	</table>
{/if}
