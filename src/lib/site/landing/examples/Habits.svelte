<script lang="ts">
	import { site as t } from '#lib/i18n/site.ts';

	let { written = false }: { written?: boolean } = $props();

	const DONE = ['1101', '1110', '1101', '1111', '0101', '1110', '1101'];
</script>

{#if written}
	<div class="ink ink-habits">
		<p>
			<span></span>{#each t.habits.noted as habit (habit)}<span>{habit}</span>{/each}
		</p>
		{#each t.habits.days as day, i (day)}
			<p>
				<span>{day}</span>
				{#each DONE[i] as done, j (j)}
					<span>
						{#if done === '1'}
							<svg viewBox="0 0 20 20">
								<path d="M3 11.5c2 1.600 3.200 3.400 4.300 5.500C9.300 11 12.600 6.300 18 2.500" />
							</svg>
						{/if}
					</span>
				{/each}
			</p>
		{/each}
	</div>
{:else}
	<table class="made-habits">
		<thead>
			<tr>
				<th>{t.habits.day}</th>
				{#each t.habits.columns as column (column)}<th>{column}</th>{/each}
			</tr>
		</thead>
		<tbody>
			{#each t.habits.days as day, i (day)}
				<tr>
					<td>{day}</td>
					{#each DONE[i] as done, j (j)}
						<td>
							<span class={['made-check', done === '1' && 'made-checked']}>
								{#if done === '1'}
									<svg viewBox="0 0 16 16"><path d="m4 8.300 2.800 2.800L12.200 5.500" /></svg>
								{/if}
							</span>
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<td>{t.habits.checked}</td>
				{#each t.habits.shares as share, i (i)}<td>{share}</td>{/each}
			</tr>
		</tfoot>
	</table>
{/if}
