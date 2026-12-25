<script lang="ts">
	import type { Snippet } from 'svelte';

	import { formatNumber } from '#lib/client/format.ts';
	import { fold } from '#lib/core/form.ts';
	import type { Rec } from '#lib/core/model.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Drawer from '#lib/ui/Drawer.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Row from '#lib/ui/Row.svelte';

	type Scope = {
		/** The field's name, and what is picked in it; empty before a pick. */
		name: string;
		value: string;
		choices: { name: string; last: string }[];
		onpick: (name: string) => void;
	};

	let {
		scope,
		day,
		rowsHref,
		rowsCount,
		date,
		other,
		options,
		openName,
		selected,
		logged,
		summary,
		full,
		onopen,
		onrow,
		onmore,
		panel
	}: {
		/** Absent where the options do not depend on anything. */
		scope?: Scope;
		/** The day logged, as it reads: today, or a date. */
		day: string;
		rowsHref?: string;
		rowsCount: number;
		date?: Snippet<[close: () => void]>;
		other: { name: string; names: string[]; onpick: (name: string) => void };
		options: { name: string; done: number; planned: number; target: string }[];
		openName: string | null;
		/** The logged row being corrected. */
		selected?: string | null;
		/** The day's rows of the open option, oldest first. */
		logged: Rec[];
		summary: (row: Rec) => string;
		full: boolean;
		onopen: (name: string) => void;
		onrow: (row: Rec) => void;
		onmore: (event: MouseEvent) => void;
		panel: Snippet;
	} = $props();

	const MOST_SQUARES = 12;

	let picking = $state(false);
	let seeking = $state(false);
	let search = $state('');

	const unpicked = $derived(scope !== undefined && scope.value === '');
	const sought = $derived(search.trim());
	const matching = $derived(other.names.filter((name) => fold(name).includes(fold(sought))));
	const known = $derived(other.names.some((name) => fold(name) === fold(sought)));

	function take(name: string): void {
		seeking = false;
		search = '';
		other.onpick(name);
	}
</script>

{#snippet rows()}
	{#if rowsHref !== undefined}
		<Row href={rowsHref} value={formatNumber(rowsCount)}>{words.allRows}</Row>
	{/if}
{/snippet}

{#if scope !== undefined && unpicked}
	<div class="-mx-4 flex flex-col">
		<h2 class="px-4 pb-1 text-sm font-medium text-ink-3">{words.todays(scope.name)}</h2>
		{#each scope.choices as choice (choice.name)}
			<Row value={choice.last} onclick={() => scope.onpick(choice.name)} data-enters>
				<span class="text-title font-semibold tight">{choice.name}</span>
			</Row>
		{/each}
		{@render rows()}
	</div>
{:else}
	<div class="-mx-4 -mt-3.5 flex flex-col">
		<Row onclick={() => (picking = true)}>
			{#if scope !== undefined}<b class="font-semibold">{scope.value}</b>{/if}
			<span class="text-ink-3">{day}</span>
			{#snippet end()}<Icon name="chevron-down" class="size-4 text-ink-3" />{/snippet}
		</Row>
		{#each options as option (option.name)}
			{@const open = option.name === openName}
			<div class="flex flex-col border-b border-rule">
				<Row
					expanded={open}
					value={open ? undefined : option.target}
					onclick={() => onopen(option.name)}
					data-enters
				>
					{option.name}
					{#snippet end()}
						<span
							class="flex shrink-0 gap-1"
							role="img"
							aria-label={words.progress(option.done, option.planned)}
						>
							{#if Math.max(option.planned, option.done) > MOST_SQUARES}
								<span class="text-ink-3 tabular-nums">
									{formatNumber(option.done)} / {formatNumber(option.planned)}
								</span>
							{:else}
								{#each { length: Math.max(option.planned, option.done) }, at (at)}
									<span class="size-3 rounded-box {at < option.done ? 'bg-fill' : 'bg-button'}"
									></span>
								{/each}
							{/if}
						</span>
					{/snippet}
				</Row>
				{#if open}
					{#each logged as row, at (row.id)}
						<Row chosen={row.id === selected} onclick={() => onrow(row)}>
							<span class="inline-block w-8 text-ink-3 tabular-nums">{at + 1}</span>
							<span class="tabular-nums">{summary(row)}</span>
							{#snippet end()}<Icon name="chevron" class="size-4 text-ink-3" />{/snippet}
						</Row>
					{/each}
					{#if full}
						<Row onclick={onmore}>
							<span class="flex items-center gap-2 text-ink-3">
								<Icon name="plus" class="size-4" />{words.oneMore}
							</span>
						</Row>
					{/if}
					<div class="flex flex-col gap-3 px-4 pt-2 pb-4">
						{@render panel()}
					</div>
				{/if}
			</div>
		{/each}
		<Row onclick={() => (seeking = true)}>
			<span class="flex items-center gap-2 text-ink-3">
				<Icon name="plus" class="size-4" />{words.otherOf(other.name)}
			</span>
		</Row>
	</div>
{/if}

<Drawer bind:open={picking} title={scope?.name ?? day}>
	<div class="flex flex-col gap-4">
		{#if scope !== undefined}
			<div class="-mx-4 flex flex-col">
				{#each scope.choices as choice (choice.name)}
					<Row
						chosen={choice.name === scope.value}
						value={choice.last}
						onclick={() => {
							picking = false;
							scope.onpick(choice.name);
						}}
					>
						{choice.name}
					</Row>
				{/each}
			</div>
		{/if}
		{@render date?.(() => (picking = false))}
		<div class="-mx-4 flex flex-col">{@render rows()}</div>
	</div>
</Drawer>

<Drawer bind:open={seeking} title={other.name} onclose={() => (search = '')}>
	<div class="flex min-h-72 flex-col gap-2">
		<Input bind:value={search} placeholder={words.searchIn(other.name)} aria-label={other.name} />
		<div class="-mx-4 flex flex-col">
			{#if sought !== '' && !known}
				<Row onclick={() => take(sought)}>
					<span class="flex items-center gap-2"><Icon name="plus" class="size-4" />{sought}</span>
				</Row>
			{/if}
			{#each matching as name (name)}
				<Row onclick={() => take(name)}>{name}</Row>
			{/each}
		</div>
	</div>
</Drawer>
