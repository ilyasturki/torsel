<script lang="ts">
	import type { FieldDef, Rec, Value } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import Button from '#lib/ui/Button.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';

	import CellValue from './CellValue.svelte';
	import type { RowSaid } from './RowIndex.svelte';
	import { compared } from './wide.ts';

	let {
		rows,
		blocks,
		read,
		said,
		onopen,
		ondrop
	}: {
		rows: Rec[];
		blocks: FieldDef[][];
		read: (row: Rec, field: FieldDef) => Value | undefined;
		said: (row: Rec) => RowSaid;
		onopen: (id: string) => void;
		ondrop: (id: string) => void;
	} = $props();

	const parts = $derived(compared(blocks, rows, read));
	const twins = $derived(new Set(rows.map((row) => said(row).name)).size < rows.length);
</script>

<div class="overflow-x-auto">
	<table class="w-full border-separate border-spacing-0 text-left">
		<thead>
			<tr>
				<td class="sticky left-0 z-10 w-40 border-b border-rule-strong bg-band max-sm:w-28"></td>
				{#each rows as row (row.id)}
					{@const { name, about } = said(row)}
					<th
						scope="col"
						class="min-w-40 border-b border-l border-b-rule-strong border-l-rule-col bg-band py-1 pr-1 pl-1 align-top font-medium max-sm:min-w-28"
					>
						<span class="flex items-start justify-between gap-1">
							<Button
								variant="ghost"
								class="h-auto! min-h-control min-w-0 justify-start! px-2! text-left whitespace-normal!"
								onclick={() => onopen(row.id)}
							>
								<span class="min-w-0">
									<span class="line-clamp-2">{name}</span>
									{#if twins && about !== ''}
										<span class="line-clamp-2 text-sm font-normal text-ink-3">{about}</span>
									{/if}
								</span>
							</Button>
							<IconButton icon="x" label={words.dropRow(name)} onclick={() => ondrop(row.id)} />
						</span>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each parts.differing as block, at (at)}
				{#each block as field, line (field.id)}
					{@const rule = line === block.length - 1 ? 'border-b-rule-strong' : 'border-b-rule'}
					<tr data-differs={field.name}>
						<th
							scope="row"
							class="sticky left-0 z-10 border-b bg-band px-3 py-2 align-top text-sm font-medium text-ink-3 {rule}"
						>
							{field.name}
						</th>
						{#each rows as row (row.id)}
							<td class="border-b border-l border-l-rule-col px-3 py-2 align-top {rule}">
								<CellValue {field} value={read(row, field)} wrap stars />
							</td>
						{/each}
					</tr>
				{/each}
			{/each}
		</tbody>
	</table>
</div>

{#if parts.same.length > 0}
	<Disclosure label={words.sameForAll(rows.length)} class="w-full">
		<dl class="board-columns">
			{#each parts.same as field (field.id)}
				<div
					class="grid min-h-control break-inside-avoid grid-cols-props items-center gap-x-3 border-b border-rule px-3 py-1"
				>
					<dt class="text-sm text-ink-3">{field.name}</dt>
					<dd class="min-w-0"><CellValue {field} value={read(rows[0], field)} wrap stars /></dd>
				</div>
			{/each}
		</dl>
	</Disclosure>
{/if}
{#if parts.empty.length > 0}
	<p class="px-3 py-2 text-sm text-ink-3">
		{words.emptyForAll}
		<span class="ml-2 text-ink">{parts.empty.map((field) => field.name).join(', ')}</span>
	</p>
{/if}
