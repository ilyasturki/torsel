<script lang="ts">
	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { folding, gridJump } from '#lib/client/grid.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { downloadCsv, shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { duplicateTable } from '#lib/core/duplicate.ts';
	import { numberedName } from '#lib/core/names.ts';
	import { sortsOf, type TableDef, type ViewDef } from '#lib/core/model.ts';
	import { isPublishable } from '#lib/core/published.ts';
	import { common } from '#lib/i18n/common.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { names } from '#lib/i18n/names.ts';
	import { publish as publishWords } from '#lib/i18n/publish.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import type { IconName } from '#lib/ui/Icon.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { roomy, wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import MenuSeparator from '#lib/ui/MenuSeparator.svelte';
	import MenuSub from '#lib/ui/MenuSub.svelte';
	import Row from '#lib/ui/Row.svelte';

	import DeleteTableDialog from './DeleteTableDialog.svelte';
	import LeaveTableDialog from './LeaveTableDialog.svelte';
	import MoveDialog from './MoveDialog.svelte';
	import PublishDialog from './PublishDialog.svelte';
	import ShareDialog from './ShareDialog.svelte';
	import { addView, screenName, viewIcon } from './views.ts';
	import { choiceOf, choose } from './wide-choice.svelte.ts';

	export type Rules = 'filter' | 'sort' | 'colors';

	type Item = {
		label: string;
		icon: IconName;
		act?: () => void;
		href?: string;
		/** How many are set, in grey after the name. */
		count?: number;
		current?: boolean;
		shortcut?: string;
		/** What it opens takes the focus the closing menu would hand back. */
		hands?: boolean;
	};

	let {
		open = $bindable(false),
		anchor = null,
		table,
		view,
		views,
		ondisplay,
		onrules
	}: {
		open?: boolean;
		anchor?: HTMLElement | null;
		table: TableDef;
		view?: ViewDef;
		views: ViewDef[];
		ondisplay: () => void;
		onrules: (kind: Rules) => void;
	} = $props();

	let handed = false;
	let more = $state(false);
	let publishing = $state(false);
	let sharing = $state(false);
	let moving = $state(false);
	let leaving = $state(false);
	let deleting = $state(false);

	$effect(() => {
		if (!open) more = false;
	});

	// Someone else's table keeps its name, fields and screens from here.
	const owned = $derived.by(() => {
		void app.version;
		return app.owns(table.id);
	});

	const guest = $derived.by(() => {
		void app.version;
		return !!me.account && app.guest(table.id) !== null;
	});

	// A table a source fills takes no rows from a file, and a file can bring new fields.
	const imports = $derived.by(() => {
		void app.version;
		return owned && app.canAddRows(table.id);
	});

	const shown = $derived.by((): Item[] => {
		void app.version;
		if (views.length < 2) return [];
		const named = views.map(screenName);
		const twin = (at: number): number =>
			named.slice(0, at).filter((name) => name === named[at]).length;
		return views.map((other, at) => ({
			label: twin(at) === 0 ? named[at] : `${named[at]} ${twin(at) + 1}`,
			icon: viewIcon(other.type),
			current: other.id === view?.id,
			shortcut: at < 9 ? keys('alt', String(at + 1)) : undefined,
			href: tableUrl(table.id, other.id)
		}));
	});

	const tools = $derived.by((): Item[] => {
		if (view === undefined) return [];
		const { config, type } = view;
		const rules = (kind: Rules, label: string, icon: IconName, count: number): Item => ({
			label,
			icon,
			count,
			hands: true,
			act: () => onrules(kind)
		});
		return [
			...(type === 'entry'
				? []
				: [rules('filter', ruleWords.filter, 'filter', (config.filters ?? []).length)]),
			...(type === 'grid'
				? [
						rules('sort', viewWords.sort, 'sort', sortsOf(config).length),
						rules('colors', ruleWords.colors, 'color', (config.colors ?? []).length)
					]
				: []),
			// A grid carries its own add at the head of the next column; a phone's list has none.
			...(type === 'grid' && owned && !wide.current
				? [
						{
							label: words.addField,
							icon: 'plus' as const,
							hands: true,
							act: () => {
								shell.addingField = true;
							}
						}
					]
				: []),
			{ label: viewWords.display, icon: 'settings', act: ondisplay }
		];
	});

	const makes = $derived.by((): Item[] =>
		owned
			? [
					{
						label: viewWords.newChart,
						icon: 'view-chart',
						act: () => addView(table.id, 'chart')
					},
					...(me.account
						? [
								{
									label: shareWords.share,
									icon: 'email' as const,
									act: () => {
										sharing = true;
									}
								}
							]
						: [])
				]
			: []
	);

	const rare = $derived.by((): Item[] => {
		const items: Item[] = [];
		if (view !== undefined) {
			items.push({
				label: words.exportCsv,
				icon: 'arrow-up',
				act: () => downloadCsv(table.id, view.id)
			});
		}
		if (imports) {
			items.push({
				label: words.importHere,
				icon: 'arrow-down',
				act: () => (shell.importing = { into: table.id })
			});
		}
		if (owned && view !== undefined && isPublishable(view.type) && me.account) {
			items.push({
				label: publishWords.publish,
				icon: 'link',
				act: () => (publishing = true)
			});
		}
		if (view?.type === 'grid' && wide.current) {
			items.push({ label: words.fitAll, icon: 'fit', act: () => (gridJump.fitAll += 1) });
			// Wider, the header holds both.
			if (!roomy.current && folding.table === table.id) {
				const { plain } = choiceOf(table.id);
				items.push(
					{
						label: plain ? gridWords.fewerColumns : gridWords.allColumns,
						icon: 'view-grid',
						act: () => choose(table.id, { plain: !plain })
					},
					{ label: gridWords.findColumn, icon: 'search', act: () => (gridJump.finder = anchor) }
				);
			}
		}
		if (owned) {
			items.push(
				{ label: viewWords.newRows, icon: 'view-grid', act: () => addView(table.id, 'grid') },
				{ label: viewWords.newForm, icon: 'view-entry', act: () => addView(table.id, 'entry') },
				{ label: viewWords.newCards, icon: 'view-list', act: () => addView(table.id, 'list') },
				{
					label: words.renameTable,
					icon: 'pencil',
					hands: true,
					act: () => (shell.renamingTable = table.id)
				},
				{ label: words.duplicateTable, icon: 'copy', act: duplicate },
				{
					label: homeWords.moveTo,
					icon: 'open',
					hands: true,
					act: () => (moving = true)
				}
			);
		}
		return items;
	});

	const last = $derived.by((): Item | null => {
		if (owned) return { label: words.deleteTable, icon: 'x', act: () => (deleting = true) };
		return guest ? { label: shareWords.leave, icon: 'x', act: () => (leaving = true) } : null;
	});

	function run(item: Item): void {
		handed = item.hands === true;
		open = false;
		item.act?.();
	}

	/** A click for a new tab or window leaves the sheet as it is. */
	function follow(event: MouseEvent): void {
		if (!event.metaKey && !event.ctrlKey && !event.shiftKey) open = false;
	}

	function keepHandedFocus(event: Event): void {
		if (handed) event.preventDefault();
		handed = false;
	}

	function duplicate(): void {
		const name = numberedName(
			app.ws.tables(table.space).map((other) => other.name),
			names.copy(table.name)
		);
		const made = duplicateTable(app.ws, table.id, name);
		applyWithUndo(made.changes, words.tableDuplicated(name));
		void goto(tableUrl(made.id));
	}
</script>

{#snippet lines(items: Item[])}
	{#each items as item (item.href ?? item.label + item.icon)}
		<MenuItem
			href={item.href}
			icon={item.icon}
			shortcut={item.shortcut}
			checked={item.current}
			onSelect={item.href === undefined ? () => run(item) : undefined}
		>
			<span class="flex gap-2">
				<span class="max-w-80 flex-1 truncate">{item.label}</span>
				{#if item.count}<span class="text-ink-3 tabular-nums">{item.count}</span>{/if}
			</span>
		</MenuItem>
	{/each}
{/snippet}

{#snippet taps(items: Item[])}
	{#each items as item (item.href ?? item.label + item.icon)}
		<Row
			href={item.href}
			chevron={false}
			icon={item.icon}
			chosen={item.current}
			value={item.count ? String(item.count) : undefined}
			onclick={item.href === undefined ? () => run(item) : follow}
		>
			{item.label}
		</Row>
	{/each}
{/snippet}

{#if wide.current}
	<Menu bind:open {anchor} label={table.name} align="end" onCloseAutoFocus={keepHandedFocus}>
		{#if shown.length > 0}
			{@render lines(shown)}
			<MenuSeparator />
		{/if}
		{@render lines(tools)}
		{@render lines(makes)}
		{#if rare.length > 0}
			<MenuSub icon="more" label={common.more}>{@render lines(rare)}</MenuSub>
		{/if}
		{#if last !== null}
			<MenuSeparator />
			{@render lines([last])}
		{/if}
	</Menu>
{:else}
	<Dialog bind:open title={table.name} readFirst onCloseAutoFocus={keepHandedFocus}>
		<div class="-mx-4 flex flex-col items-stretch">
			{#if shown.length > 0}
				{@render taps(shown)}
				<div class="h-2 border-y border-rule bg-band"></div>
			{/if}
			{@render taps(tools)}
			{@render taps(makes)}
			{#if rare.length > 0}
				<Disclosure bind:open={more}>{@render taps(rare)}</Disclosure>
			{/if}
			{#if last !== null}
				<div class="h-2 border-y border-rule bg-band"></div>
				{@render taps([last])}
			{/if}
		</div>
	</Dialog>
{/if}

{#if view !== undefined}
	<PublishDialog bind:open={publishing} {view} />
{/if}
<ShareDialog bind:open={sharing} {table} />
<MoveDialog bind:open={moving} table={table.id} />
<LeaveTableDialog bind:open={leaving} {table} />
<DeleteTableDialog bind:open={deleting} {table} />
