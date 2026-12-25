<script lang="ts" generics="Row">
	import type { Snippet } from 'svelte';

	import { focus } from './styles.ts';
	import { swiped } from './swipe.ts';

	let {
		rows,
		count,
		id,
		column = 'max-content',
		template,
		head,
		cell,
		onpick,
		onswipe,
		lit,
		ruled = false,
		wrap = false,
		class: extra = ''
	}: {
		rows: readonly Row[];
		/** How many columns each row has. */
		count: number;
		id: (row: Row) => string;
		/** The width of each column, where they are all alike. */
		column?: string;
		/** `grid-template-columns` of every line. A picked list sizes each line alone, so no `max-content`. */
		template?: string;
		head?: Snippet<[number]>;
		cell: Snippet<[Row, number, number]>;
		/** Makes it a list to pick a row from, rather than a table to read. */
		onpick?: (row: Row) => void;
		/** Removes a picked list's row swiped to the left. */
		onswipe?: (row: Row) => void;
		lit?: (row: Row) => boolean;
		ruled?: boolean;
		/** A picked list's long values take a second line rather than being cut. */
		wrap?: boolean;
		class?: string;
	} = $props();

	const columns = $derived(Array.from({ length: count }, (_, at) => at));
	const fit = $derived(wrap ? 'min-w-0 wrap-break-word' : 'truncate');

	const headCell = $derived(
		ruled ? 'border-b border-rule px-2 py-1.5 whitespace-nowrap' : 'py-0.5 pr-3'
	);
	const bodyCell = $derived(
		ruled ? 'min-w-0 border-b border-rule px-2 py-1' : 'min-w-0 py-0.5 pr-3'
	);
</script>

{#if onpick}
	<div class="flex shrink-0 flex-col {extra}">
		{#if head && rows.length > 0}
			<div
				class="sticky top-0 z-10 grid min-h-8 shrink-0 items-center gap-2 border-b border-rule bg-band px-4 py-1 text-sm font-medium text-ink-3"
				style:grid-template-columns={template}
			>
				{#each columns as column (column)}
					<span class={fit}>{@render head(column)}</span>
				{/each}
			</div>
		{/if}
		<ul class="flex flex-col">
			{#each rows as row, at (id(row))}
				<li>
					<button
						type="button"
						{@attach swiped(onswipe && (() => onswipe(row)))}
						class="grid min-h-row w-full items-center gap-2 border-b border-rule px-4 text-left transition-colors motion {focus} {lit?.(
							row
						)
							? 'bg-selected'
							: 'hover:bg-tint'}"
						style:grid-template-columns={template}
						onclick={() => onpick(row)}
					>
						{#each columns as column (column)}
							<span class={fit}>{@render cell(row, column, at)}</span>
						{/each}
					</button>
				</li>
			{/each}
		</ul>
	</div>
{:else}
	<div
		class="grid grid-cols-[repeat(var(--count),var(--column))] content-start {extra}"
		style:--count={count}
		style:--column={column}
		style:grid-template-columns={template}
		role="table"
	>
		{#if head}
			<div
				class="col-span-full grid grid-cols-subgrid items-end font-medium {ruled
					? 'sticky top-0 bg-band'
					: 'text-ink-3'}"
				role="row"
			>
				{#each columns as column (column)}
					<span class={headCell} role="columnheader">{@render head(column)}</span>
				{/each}
			</div>
		{/if}
		{#each rows as row, at (id(row))}
			<div class="col-span-full grid grid-cols-subgrid items-start" role="row">
				{#each columns as column (column)}
					<span class={bodyCell} role="cell">{@render cell(row, column, at)}</span>
				{/each}
			</div>
		{/each}
	</div>
{/if}
