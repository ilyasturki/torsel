<script lang="ts">
	import type { Snippet } from 'svelte';

	import { formatNumber } from '#lib/client/format.ts';
	import { fold } from '#lib/core/form.ts';
	import type { Rec } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Calendar from '#lib/ui/Calendar.svelte';
	import Drawer from '#lib/ui/Drawer.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Popover from '#lib/ui/Popover.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { focus } from '#lib/ui/styles.ts';

	type Scope = {
		/** The field's name, and what is picked in it; empty before a pick. */
		name: string;
		value: string;
		choices: { name: string; last: string }[];
		onpick: (name: string) => void;
	};

	type Line = { number: number; last: string; now: string; row?: Rec };

	let {
		scope,
		day,
		calendar,
		onclose,
		rowsHref,
		rowsCount,
		other,
		options,
		openName,
		noun,
		note,
		lastDay,
		nowDay,
		lines,
		current,
		loose,
		flashed,
		onopen,
		online,
		onrow,
		panel,
		actions
	}: {
		/** Absent where the options do not depend on anything. */
		scope?: Scope;
		/** The day logged, as it reads: today, or a date. */
		day: string;
		/** Absent where the day cannot be picked. */
		calendar?: { value: string; marks: Set<string>; onpick: (day: string) => void };
		onclose?: () => void;
		rowsHref?: string;
		rowsCount: number;
		other: { name: string; names: string[]; onpick: (name: string) => void };
		options: { name: string; done: number; planned: number }[];
		openName: string | null;
		/** What a line is called, and so many of them; absent where nothing names it. */
		noun?: { one: string; of: (count: number) => string };
		/** What the source says of the open option, under the source table's name. */
		note?: { from: string; says: string };
		lastDay: string;
		nowDay: string;
		/** The open option's lines. */
		lines: Line[];
		/** The line the boxes stand on. */
		current: number | null;
		/** The row being corrected is on none of them: another day's, or another session's. */
		loose: boolean;
		/** The row just added. */
		flashed: string | null;
		onopen: (name: string) => void;
		online: (number: number) => void;
		onrow: (row: Rec) => void;
		panel: Snippet;
		actions: Snippet;
	} = $props();

	let picking = $state<'scope' | 'day' | null>(null);
	let seeking = $state(false);
	let search = $state('');
	let dayButton = $state<HTMLElement | null>(null);

	const unpicked = $derived(scope !== undefined && scope.value === '');
	const sought = $derived(search.trim());
	const matching = $derived(other.names.filter((name) => fold(name).includes(fold(sought))));
	const known = $derived(other.names.some((name) => fold(name) === fold(sought)));

	const COLUMNS = 'grid grid-cols-12 items-center gap-2';
	const picker = `inline-flex h-control min-w-0 items-center gap-1.5 rounded-box px-2 transition-colors motion hover:bg-tint-2 aria-expanded:bg-tint-2 ${focus}`;
	const link = `flex min-h-control items-center gap-2 self-start rounded-box px-4 text-ink-3 transition-colors motion hover:text-ink ${focus}`;

	function take(name: string): void {
		seeking = false;
		search = '';
		other.onpick(name);
	}

	function pickDay(day: string): void {
		picking = null;
		calendar?.onpick(day);
	}

	function status({ done, planned }: { done: number; planned: number }): string {
		if (done > 0 && planned > 0) return words.linesDone(done, planned, noun?.one ?? '');
		return noun && (done || planned) ? noun.of(done || planned) : '';
	}
</script>

{#snippet state(option: { done: number; planned: number })}
	{#if option.planned > 0 && option.done >= option.planned}
		<Icon name="check" label={words.logged} class="size-4" />
	{:else}
		<span class="shrink-0 font-normal text-ink-3">{status(option)}</span>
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
		{#if rowsHref !== undefined}
			<Row href={rowsHref} value={formatNumber(rowsCount)}>{words.allRows}</Row>
		{/if}
	</div>
{:else}
	<div class="-mx-4 -mt-3.5 flex flex-col">
		<div class="flex items-center gap-1 border-b border-rule px-2 py-1.5">
			{#if scope !== undefined}
				{#if wide.current}
					<Menu label={scope.name}>
						{#snippet trigger(props)}
							<button {...props} type="button" class="{picker} font-semibold">
								<span class="truncate">{scope.value}</span>
								<Icon name="chevron-down" class="size-4 shrink-0 text-ink-3" />
							</button>
						{/snippet}
						{#each scope.choices as choice (choice.name)}
							<MenuItem
								checked={choice.name === scope.value}
								onSelect={() => scope.onpick(choice.name)}
							>
								<span class="flex justify-between gap-4">
									<span class="truncate">{choice.name}</span>
									<span class="shrink-0 text-ink-3">{choice.last}</span>
								</span>
							</MenuItem>
						{/each}
					</Menu>
				{:else}
					<button
						type="button"
						class="{picker} font-semibold"
						aria-haspopup="dialog"
						onclick={() => (picking = 'scope')}
					>
						<span class="truncate">{scope.value}</span>
						<Icon name="chevron-down" class="size-4 shrink-0 text-ink-3" />
					</button>
				{/if}
			{/if}
			{#if calendar === undefined}
				<span class="px-2 text-ink-3">{day}</span>
			{:else}
				<button
					bind:this={dayButton}
					type="button"
					class={picker}
					aria-haspopup="dialog"
					aria-expanded={picking === 'day'}
					onclick={() => (picking = picking === 'day' ? null : 'day')}
				>
					<span class="truncate">{day}</span>
					<Icon name="chevron-down" class="size-4 shrink-0 text-ink-3" />
				</button>
			{/if}
			{#if onclose !== undefined}
				<span class="ml-auto">
					<IconButton icon="x" label={common.close} onclick={onclose} />
				</span>
			{/if}
		</div>
		{#each options as option (option.name)}
			{@const open = option.name === openName}
			<div class="flex flex-col border-b border-rule">
				<button
					type="button"
					class="flex min-h-row items-center gap-3 px-4 py-2 text-left transition-colors motion hover:bg-tint {focus} {open
						? 'font-semibold'
						: ''}"
					aria-expanded={open}
					onclick={() => onopen(option.name)}
					data-enters
				>
					<span class="min-w-0 flex-1 truncate">{option.name}</span>
					{@render state(option)}
				</button>
				{#if open}
					<div class="flex flex-col pb-3">
						{#if note}
							<p class="px-4 pb-2 text-ink-3">
								{words.ofDay(note.from)} <b class="font-semibold text-ink">{note.says}</b>
							</p>
						{/if}
						<div class="{COLUMNS} px-4 pb-1 text-sm text-ink-3" aria-hidden="true">
							<span class="col-span-2 truncate">{noun?.one ?? ''}</span>
							<span class="col-span-5 truncate">{lastDay}</span>
							<span class="col-span-4 truncate">{nowDay}</span>
						</div>
						{#each lines as line (line.number)}
							{@const on = line.number === current}
							<button
								type="button"
								class="{COLUMNS} min-h-row px-4 text-left tabular-nums transition-colors motion {focus} {on ||
								(line.row !== undefined && line.row.id === flashed)
									? 'bg-selected mark-selected'
									: 'hover:bg-tint'}"
								aria-pressed={on}
								data-testid="entry-line"
								onclick={() => (line.row ? onrow(line.row) : online(line.number))}
							>
								<span class="col-span-2 text-ink-3">{line.number}</span>
								<span class="col-span-5 truncate text-ink-3">{line.last}</span>
								<span class="col-span-4 truncate font-semibold">{line.now}</span>
								{#if line.row}<Icon name="check" label={words.logged} class="size-4" />{/if}
							</button>
							{#if on}
								<div class="flex flex-col gap-3 bg-selected px-4 pt-2 pb-3">
									{@render panel()}
								</div>
							{/if}
						{/each}
						{#if loose}
							<div class="flex flex-col gap-3 bg-selected px-4 pt-2 pb-3">
								{@render panel()}
							</div>
						{/if}
						<button type="button" class={link} onclick={() => online(lines.length + 1)}>
							<Icon name="plus" class="size-4" />{noun
								? `${noun.one} ${lines.length + 1}`
								: words.oneMore}
						</button>
						<div class="flex flex-col px-4 pt-2 empty:hidden">
							{@render actions()}
						</div>
					</div>
				{/if}
			</div>
		{/each}
		{#if loose && openName === null}
			<div class="flex flex-col gap-3 border-b border-rule bg-selected px-4 pt-2 pb-3">
				{@render panel()}
				{@render actions()}
			</div>
		{/if}
		<button type="button" class="{link} self-stretch py-2" onclick={() => (seeking = true)}>
			<Icon name="plus" class="size-4" />{words.otherOf(other.name)}
		</button>
		{#if rowsHref !== undefined}
			<Row href={rowsHref} value={formatNumber(rowsCount)}>{words.allRows}</Row>
		{/if}
	</div>
{/if}

{#if calendar !== undefined && wide.current}
	<Popover
		bind:open={
			() => picking === 'day',
			(open) => {
				if (!open) picking = null;
			}
		}
		anchor={dayButton}
		align="start"
		role="dialog"
		aria-label={day}
		class="z-40 w-74 p-3"
		onInteractOutside={(event) => {
			if (event.target instanceof Node && dayButton?.contains(event.target)) event.preventDefault();
		}}
	>
		<Calendar value={calendar.value} marks={calendar.marks} shortcuts={false} onpick={pickDay} />
	</Popover>
{:else if calendar !== undefined}
	<Drawer open={picking === 'day'} title={day} onclose={() => (picking = null)}>
		<Calendar value={calendar.value} marks={calendar.marks} shortcuts={false} onpick={pickDay} />
	</Drawer>
{/if}

{#if scope !== undefined && !wide.current}
	<Drawer open={picking === 'scope'} title={scope.name} onclose={() => (picking = null)}>
		<div class="-mx-4 flex flex-col">
			{#each scope.choices as choice (choice.name)}
				<Row
					chosen={choice.name === scope.value}
					value={choice.last}
					onclick={() => {
						picking = null;
						scope.onpick(choice.name);
					}}
				>
					{choice.name}
				</Row>
			{/each}
		</div>
	</Drawer>
{/if}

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
