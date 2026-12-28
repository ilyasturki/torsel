<script lang="ts">
	import { goto } from '$app/navigation';
	import { Dialog } from 'bits-ui';

	import { app } from '#lib/client/app.svelte.ts';
	import { backLayer } from '#lib/client/back.ts';
	import { rowsView } from '#lib/client/directory.svelte.ts';
	import { gridJump } from '#lib/client/grid.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { Condition } from '#lib/core/conditions.ts';
	import { kindOf } from '#lib/core/conditions.ts';
	import type { Change, Value, ViewDef } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Icon, { type IconName } from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import { focus } from '#lib/ui/styles.ts';

	import { filteredRows } from './grid.ts';
	import { formulaHits } from './rules.ts';
	import { bare, search, type Found } from './search.ts';
	import { viewIcon, viewNames } from './views.ts';

	let {
		tableId,
		view,
		anchor
	}: {
		tableId: string;
		/** The display on screen. */
		view: ViewDef | undefined;
		anchor: HTMLElement | null;
	} = $props();

	let query = $state('');
	let scope = $state('all');
	let choosing = $state(false);
	let at = $state(0);
	let box = $state<HTMLInputElement>();
	let list = $state<HTMLElement>();

	const table = $derived.by(() => {
		void app.version;
		return app.ws.table(tableId);
	});
	const columns = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId).filter((field) => field.type !== 'image');
	});
	const column = $derived(columns.find((field) => field.id === scope));

	const close = () => (shell.searching = false);

	/** A computer keeps the form beside the Add button: it is no display to go to. */
	function displays(id: string): { view: ViewDef; name: string }[] {
		const shown = app.ws.views(id).filter((item) => !wide.current || item.type !== 'entry');
		const names = viewNames(shown);
		return shown.map((item, index) => ({ view: item, name: names[index] ?? '' }));
	}

	/** The display a column or a value is shown in: the rows on screen, else the table's. */
	function rowsIn(id: string): ViewDef | undefined {
		if (id === tableId && (view?.type === 'grid' || view?.type === 'list')) return view;
		const rows = rowsView(id);
		return app.ws.views(id).find((item) => item.id === rows);
	}

	function write(
		shown: ViewDef,
		patch: ViewDef['config'],
		label: string,
		apply: (changes: Change[], label: string) => unknown = (changes, said) =>
			app.apply(changes, said)
	): void {
		const config = JSON.parse(JSON.stringify({ ...shown.config, ...patch })) as Value;
		apply(updateRecord(app.ws, shown.id, { config }), label);
	}

	function open(found: Found): void {
		close();
		if (found.kind === 'table') return void goto(tableUrl(found.table.id));
		if (found.kind === 'view') return void goto(tableUrl(found.table.id, found.view.id));
		const { table: target, field } = found;
		const shown = rowsIn(target.id);
		if (shown === undefined) return void goto(tableUrl(target.id));
		const hidden = shown.config.hidden ?? [];
		if (hidden.includes(field.id)) {
			write(
				shown,
				{ hidden: hidden.filter((id) => id !== field.id) },
				words.columnShown(field.name)
			);
		}
		const filters = shown.config.filters ?? [];
		const many = found.kind === 'value' && found.rows.length > 1;
		if (found.kind === 'value' && many) {
			const kind = kindOf(field);
			const listed = kind === 'choice' || kind === 'choices' || kind === 'link';
			const only = found.values.length === 1 && !listed;
			const condition: Condition = {
				field: field.id,
				op: only || kind === 'date' ? 'is' : 'any-of',
				value: (only || kind === 'date' ? found.values[0] : found.values) as Value
			};
			write(
				shown,
				{ filters: [...filters.filter((item) => item.field !== field.id), condition] },
				ruleWords.filtersChanged
			);
		} else if (found.kind === 'value' && filters.length > 0) {
			const hits = formulaHits((stored) => app.formulaPreview(target.id, stored));
			const kept = filteredRows(app.ws, target.id, shown.config, app.computed(target.id), hits);
			if (!kept.some((row) => row.id === found.rows[0])) {
				// Not asked for: say so, with the way back.
				write(shown, { filters: [] }, gridWords.filterCleared, applyWithUndo);
			}
		}
		if (!many) {
			gridJump.reveal = {
				table: target.id,
				field: field.id,
				row: found.kind === 'value' ? found.rows[0] : undefined
			};
		}
		void goto(tableUrl(target.id, shown.id));
	}

	type Item = {
		key: string;
		icon: IconName;
		label: string;
		note: string;
		on?: boolean;
		pick: () => void;
	};

	function itemOf(found: Found, index: number): Item {
		const away = found.table.id !== tableId;
		const base = { key: `${found.kind}-${found.table.id}-${index}`, pick: () => open(found) };
		if (found.kind === 'table') {
			const space = app.ws.base(found.table.space)?.name ?? '';
			return { ...base, icon: 'view-grid', label: found.table.name, note: space };
		}
		if (found.kind === 'view') {
			const note = away ? found.table.name : words.aDisplay;
			return { ...base, icon: viewIcon(found.view.type), label: found.name, note };
		}
		if (found.kind === 'column') {
			const hidden = rowsIn(found.table.id)?.config.hidden?.includes(found.field.id);
			const note = away ? found.table.name : hidden ? words.hiddenColumn : gridWords.column;
			return { ...base, icon: fieldIcon(found.field.type), label: found.field.name, note };
		}
		return {
			...base,
			icon: found.rows.length > 1 ? 'filter' : fieldIcon(found.field.type),
			label: found.text,
			note: words.inRows(away ? found.table.name : found.field.name, found.rows.length)
		};
	}

	const items = $derived.by((): Item[] => {
		if (choosing) {
			return columns.map((field) => ({
				key: field.id,
				icon: fieldIcon(field.type),
				label: field.name,
				note: '',
				on: field.id === scope,
				pick: () => narrow(field.id)
			}));
		}
		void app.version;
		return search(app.ws, {
			query,
			tableId,
			scope,
			names: displays,
			computed: (id) => app.computed(id)
		}).map(itemOf);
	});

	function narrow(next: string): void {
		scope = next;
		choosing = false;
		at = 0;
		box?.focus({ preventScroll: true });
	}

	/** The part of a result that was typed, to set it apart. */
	function split(label: string): [string, string, string] {
		const needle = bare(query.trim());
		const from = choosing || needle === '' ? -1 : bare(label).indexOf(needle);
		if (from < 0) return [label, '', ''];
		const to = from + needle.length;
		return [label.slice(0, from), label.slice(from, to), label.slice(to)];
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			at = Math.max(0, Math.min(items.length - 1, at + step));
			list?.children[at]?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter' && !event.isComposing) {
			event.preventDefault();
			items[at]?.pick();
		}
	}

	const scopes = $derived([
		{ value: 'all', label: words.everywhere },
		{ value: 'table', label: table?.name ?? '' }
	]);
	const chip = `inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-box bg-button px-2.5 text-sm whitespace-nowrap hover:bg-button-hover aria-pressed:bg-fill aria-pressed:text-on-fill max-sm:h-control max-sm:px-3.5 max-sm:text-base ${focus}`;
</script>

{#snippet body()}
	<div
		class="flex shrink-0 items-center gap-2 p-1 pl-3 max-sm:h-16 max-sm:border-b max-sm:border-rule-strong max-sm:bg-canvas max-sm:px-1"
	>
		{#if wide.current}
			<Icon name="search" class="size-4 shrink-0 text-ink-3" />
		{:else}
			<IconButton icon="back" label={common.close} variant="ink" onclick={close} />
		{/if}
		<!-- svelte-ignore a11y_autofocus -->
		<input
			bind:this={box}
			bind:value={query}
			autofocus
			type="text"
			role="combobox"
			aria-label={words.search}
			aria-expanded="true"
			aria-controls="search-found"
			aria-activedescendant={items[at] === undefined ? undefined : `search-${items[at].key}`}
			placeholder={words.search}
			autocomplete="off"
			spellcheck="false"
			enterkeyhint="search"
			class="h-control min-w-0 flex-1 bg-transparent outline-none"
			oninput={() => {
				at = 0;
				choosing = false;
			}}
			{onkeydown}
		/>
		{#if query !== ''}
			<IconButton
				icon="x"
				label={words.clearSearch}
				onclick={() => {
					query = '';
					box?.focus();
				}}
			/>
		{/if}
	</div>
	<div
		class="flex shrink-0 gap-1 overflow-x-auto border-b border-rule px-2 pt-1 pb-2 max-sm:px-4 max-sm:py-3"
		role="group"
		aria-label={words.whereToSearch}
	>
		{#each scopes as item (item.value)}
			<button
				type="button"
				class={chip}
				aria-pressed={scope === item.value}
				onclick={() => narrow(item.value)}
			>
				<span class="max-w-40 truncate">{item.label}</span>
			</button>
		{/each}
		<button
			type="button"
			class={chip}
			aria-pressed={column !== undefined}
			aria-expanded={choosing}
			onclick={() => {
				choosing = !choosing;
				at = 0;
				box?.focus({ preventScroll: true });
			}}
		>
			<span class="max-w-40 truncate">{column?.name ?? words.oneColumn}</span>
			<Icon name="chevron-down" class="size-3" />
		</button>
	</div>
	<div
		bind:this={list}
		id="search-found"
		role="listbox"
		aria-label={words.search}
		class="min-h-0 overflow-y-auto py-1 empty:hidden max-sm:flex-1 max-sm:py-0 sm:max-h-110"
	>
		{#each items as item, index (item.key)}
			{@const [before, typed, after] = split(item.label)}
			<button
				type="button"
				id="search-{item.key}"
				role="option"
				tabindex={-1}
				aria-selected={index === at}
				class="flex h-9 w-full items-center gap-3 px-3 text-left hover:bg-tint-2 max-sm:h-14 max-sm:border-b max-sm:border-rule max-sm:px-4 {index ===
					at && wide.current
					? 'bg-tint-2'
					: ''}"
				onclick={item.pick}
			>
				<Icon name={item.icon} class="size-4 shrink-0 text-ink-3" />
				<span class="min-w-0 flex-1 truncate">{before}<strong>{typed}</strong>{after}</span>
				{#if item.note !== ''}
					<span class="max-w-1/2 shrink-0 truncate text-sm text-ink-3">{item.note}</span>
				{/if}
				{#if item.on}<Icon name="check" class="size-4 shrink-0 text-ink-3" />{/if}
			</button>
		{:else}
			{#if query.trim() !== ''}
				<p class="px-3 py-6 text-center text-ink-3">{words.nothingFound}</p>
			{/if}
		{/each}
	</div>
{/snippet}

{#if wide.current}
	<Popover
		bind:open={() => true, (open) => !open && close()}
		{anchor}
		side="bottom"
		align="end"
		aria-label={words.search}
		class="z-40 flex max-h-(--bits-popover-content-available-height) w-130 max-w-full flex-col"
	>
		{@render body()}
	</Popover>
{:else}
	<Dialog.Root bind:open={() => true, (open) => !open && close()}>
		<Dialog.Portal>
			<Dialog.Content
				{@attach backLayer(close)}
				aria-label={words.search}
				class="fixed inset-0 z-50 flex flex-col bg-raised pt-safe pb-safe outline-none"
			>
				{@render body()}
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{/if}
