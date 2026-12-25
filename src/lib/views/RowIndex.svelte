<script lang="ts">
	import type { Rec } from '#lib/core/model.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import { coverRules } from '#lib/ui/styles.ts';

	export type RowSaid = { name: string; about: string; figure: string };

	let {
		title,
		rows,
		current,
		picked,
		said,
		onopen,
		onpick
	}: {
		title: string;
		rows: Rec[];
		/** The row standing beside the list. */
		current: string | null;
		picked: string[];
		said: (row: Rec) => RowSaid;
		onopen: (id: string) => void;
		onpick: (id: string) => void;
	} = $props();

	const OVERSCAN = 8;

	let list = $state<HTMLElement>();
	let top = $state(0);
	let height = $state(0);
	let line = $state(44);

	const start = $derived(Math.max(0, Math.floor(top / line) - OVERSCAN));
	const end = $derived(Math.min(rows.length, Math.ceil((top + height) / line) + OVERSCAN));

	$effect(() => {
		const at = rows.findIndex((row) => row.id === current);
		if (at === -1 || list === undefined || height === 0) return;
		const from = at * line;
		if (from < list.scrollTop) list.scrollTop = from;
		else if (from + line > list.scrollTop + height) list.scrollTop = from + line - height;
	});
</script>

<div class="flex min-h-0 w-66 shrink-0 flex-col border-r border-rule-strong bg-raised">
	<div
		class="flex h-line shrink-0 items-center truncate border-b border-rule-strong pl-11 text-sm font-medium text-ink-3"
	>
		{title}
	</div>
	<div
		bind:this={list}
		bind:clientHeight={height}
		class="min-h-0 flex-1 overflow-y-auto"
		onscroll={() => (top = list?.scrollTop ?? 0)}
	>
		<div style="height: {rows.length * line}px; padding-top: {start * line}px">
			{#each rows.slice(start, end) as row, index (row.id)}
				{@const { name, about, figure } = said(row)}
				{@const on = row.id === current || picked.includes(row.id)}
				<div
					class="relative flex h-11 items-center border-b border-rule {on ? 'bg-selected' : ''}"
					{@attach (node) => {
						if (index === 0) line = node.offsetHeight;
					}}
				>
					<span class="z-10 grid h-full w-11 shrink-0 place-items-center">
						<Checkbox
							aria-label={words.tickRow(name)}
							checked={picked.includes(row.id)}
							onchange={() => onpick(row.id)}
						/>
					</span>
					<button
						type="button"
						aria-current={row.id === current}
						class="absolute inset-0 flex items-center gap-2 pr-3 pl-11 text-left transition-colors motion hover:bg-tint {coverRules}"
						onclick={() => onopen(row.id)}
					>
						<span class="min-w-0 flex-1">
							<span class="block truncate font-medium text-ink">{name}</span>
							{#if about !== ''}
								<span class="block truncate text-sm text-ink-3">{about}</span>
							{/if}
						</span>
						<span class="shrink-0 text-sm text-ink tabular-nums">{figure}</span>
					</button>
				</div>
			{/each}
		</div>
	</div>
</div>
