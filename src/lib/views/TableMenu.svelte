<script lang="ts">
	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { gridJump } from '#lib/client/grid.svelte.ts';
	import { HOME, SETTINGS, tableUrl } from '#lib/client/nav.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { downloadCsv, shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { deleteRecords } from '#lib/core/actions.ts';
	import { duplicateTable } from '#lib/core/duplicate.ts';
	import { numberedName } from '#lib/core/names.ts';
	import type { TableDef, ViewDef } from '#lib/core/model.ts';
	import { isPublishable } from '#lib/core/published.ts';
	import { names } from '#lib/i18n/names.ts';
	import { publish as publishWords } from '#lib/i18n/publish.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { common } from '#lib/i18n/common.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import MenuSeparator from '#lib/ui/MenuSeparator.svelte';
	import MenuSub from '#lib/ui/MenuSub.svelte';

	import PublishDialog from './PublishDialog.svelte';
	import LeaveTableDialog from './LeaveTableDialog.svelte';
	import ShareDialog from './ShareDialog.svelte';
	import { VIEW_TYPES, addView, viewLabel } from './views.ts';

	let {
		open = $bindable(false),
		anchor = null,
		table,
		view,
		onask,
		askOff = false,
		onviewsettings,
		onrules
	}: {
		open?: boolean;
		anchor?: HTMLElement | null;
		table: TableDef;
		view?: ViewDef;
		/** Only a phone's header lacks Ask. */
		onask?: () => void;
		/** Offline: Ask is offered but says why it can't open. */
		askOff?: boolean;
		onviewsettings?: () => void;
		onrules?: (kind: 'filter' | 'colors') => void;
	} = $props();

	// The rename input, or the panel an item opens, takes the focus the closing menu would hand back.
	let handed = false;
	let more = $state(false);
	let publishing = $state(false);
	let sharing = $state(false);
	let leaving = $state(false);

	// Someone else's table keeps its name, fields and views from here.
	const owned = $derived.by(() => {
		void app.version;
		return app.owns(table.id);
	});

	const guest = $derived.by(() => {
		void app.version;
		return !!me.account && app.guest(table.id) !== null;
	});

	const publishable = $derived(
		owned && view !== undefined && isPublishable(view.type) && !!me.account
	);

	// A table a source fills takes no rows from a file, and a file can bring new fields.
	const adds = $derived.by(() => {
		void app.version;
		return owned && app.canAddRows(table.id);
	});

	$effect(() => {
		if (!open) more = false;
	});

	const filters = $derived((view?.config.filters ?? []).length);
	const colors = $derived((view?.config.colors ?? []).length);
	// The list is the rare view: it sits with the table's rare entries.
	const everyday = VIEW_TYPES.filter((option) => option.id !== 'list');

	function colorRules(): void {
		handed = true;
		run(() => onrules?.('colors'));
	}

	const addList = (): void => addView(table.id, 'list');

	function run(action: () => void): void {
		open = false;
		action();
	}

	const importHere = (): void => {
		shell.importing = { into: table.id };
	};

	function rename(): void {
		handed = true;
		open = false;
		shell.renamingTable = table.id;
	}

	function keepHandedFocus(event: Event): void {
		if (handed) event.preventDefault();
		handed = false;
	}

	function exportHere(): void {
		if (view === undefined) return;
		downloadCsv(table.id, view.id);
	}

	const fitAll = (): void => {
		gridJump.fitAll += 1;
	};

	function duplicate(): void {
		const name = numberedName(
			app.ws.tables(table.base).map((other) => other.name),
			names.copy(table.name)
		);
		const made = duplicateTable(app.ws, table.id, name);
		applyWithUndo(made.changes, words.tableDuplicated(name));
		void goto(tableUrl(made.id));
	}

	function remove(): void {
		const label = words.tableDeleted(table.name);
		const group = app.apply(deleteRecords(app.ws, [table.id]), label);
		showToast(label, group?.id ?? null);
		open = false;
		void goto(HOME);
	}
</script>

{#snippet item(label: string, onclick: () => void, count = 0)}
	<Button variant="ghost" class="justify-start" {onclick}>
		<span class="flex-1 text-left">{label}</span>
		{#if count > 0}<span class="text-ink-3 tabular-nums">{count}</span>{/if}
	</Button>
{/snippet}

{#if wide.current}
	<Menu bind:open {anchor} label={table.name} align="end" onCloseAutoFocus={keepHandedFocus}>
		{#if onviewsettings !== undefined}
			<MenuItem icon="settings" onSelect={() => run(onviewsettings)}>
				{viewWords.viewSettings}
			</MenuItem>
		{/if}
		{#if onrules !== undefined && view?.type === 'grid'}
			<MenuItem icon="color" onSelect={colorRules}>
				<span class="flex gap-2">
					<span class="flex-1">{ruleWords.colors}</span>
					{#if colors > 0}<span class="text-ink-3 tabular-nums">{colors}</span>{/if}
				</span>
			</MenuItem>
		{/if}
		{#if owned}
			<MenuSub icon="plus" label={viewWords.newView}>
				{#each everyday as option (option.id)}
					<MenuItem icon={option.icon} onSelect={() => run(() => addView(table.id, option.id))}>
						{viewLabel(option.id)}
					</MenuItem>
				{/each}
			</MenuSub>
			<MenuItem icon="pencil" onSelect={rename}>{words.renameTable}</MenuItem>
			{#if me.account}
				<MenuItem icon="email" onSelect={() => run(() => (sharing = true))}>
					{shareWords.share}
				</MenuItem>
			{/if}
		{/if}
		<MenuSeparator />
		<MenuSub icon="more" label={common.more}>
			{#if owned}
				<MenuItem icon="copy" onSelect={() => run(duplicate)}>{words.duplicateTable}</MenuItem>
			{/if}
			{#if view?.type === 'grid'}
				<MenuItem icon="fit" onSelect={() => run(fitAll)}>{words.fitAll}</MenuItem>
			{/if}
			{#if publishable}
				<MenuItem icon="link" onSelect={() => run(() => (publishing = true))}>
					{publishWords.publish}
				</MenuItem>
			{/if}
			{#if adds}
				<MenuItem icon="arrow-down" onSelect={() => run(importHere)}>{words.importHere}</MenuItem>
			{/if}
			{#if view !== undefined}
				<MenuItem icon="arrow-up" onSelect={() => run(exportHere)}>{words.exportCsv}</MenuItem>
			{/if}
			{#if owned}
				<MenuItem icon="view-list" onSelect={() => run(addList)}>
					{viewWords.newViewOf(viewLabel('list'))}
				</MenuItem>
			{/if}
		</MenuSub>
		{#if owned}
			<MenuItem icon="x" onSelect={remove}>{words.deleteTable}</MenuItem>
		{:else if guest}
			<MenuItem icon="x" onSelect={() => run(() => (leaving = true))}>
				{shareWords.leave}
			</MenuItem>
		{/if}
		<MenuSeparator />
		<MenuItem icon="user" onSelect={() => run(() => void goto(SETTINGS))}>
			{shellWords.settings}
		</MenuItem>
	</Menu>
{:else}
	<Dialog bind:open title={table.name} onCloseAutoFocus={keepHandedFocus}>
		<div class="-mx-2 flex flex-col items-stretch">
			{#if onask !== undefined}
				{#if askOff}
					<Button variant="ghost" class="justify-start" aria-disabled="true">
						<span class="flex-1 text-left text-ink-3">{shellWords.ask}</span>
						<span class="text-sm text-ink-3">{shellWords.askOffline}</span>
					</Button>
				{:else}
					{@render item(shellWords.ask, () => run(onask))}
				{/if}
			{/if}
			{#if onviewsettings !== undefined}
				{@render item(viewWords.viewSettings, () => run(onviewsettings))}
			{/if}
			{#if onrules !== undefined}
				{@render item(ruleWords.filter, () => run(() => onrules('filter')), filters)}
				{#if view?.type === 'grid'}
					{@render item(ruleWords.colors, colorRules, colors)}
				{/if}
			{/if}
			{#if owned}
				<span class="px-3 pt-2 text-sm text-ink-3" id="new-view">{viewWords.newView}</span>
				<div class="grid grid-cols-3 gap-1 px-1 pb-1" role="group" aria-labelledby="new-view">
					{#each everyday as option (option.id)}
						<Button
							class="flex-col gap-1 py-2"
							aria-label={viewWords.newViewOf(viewLabel(option.id))}
							onclick={() => run(() => addView(table.id, option.id))}
						>
							<Icon name={option.icon} />
							<span class="text-sm">{viewLabel(option.id)}</span>
						</Button>
					{/each}
				</div>
				{@render item(words.renameTable, rename)}
				{#if me.account}
					{@render item(shareWords.share, () => run(() => (sharing = true)))}
				{/if}
			{/if}
			<Disclosure bind:open={more}>
				<div class="flex flex-col items-stretch pl-3">
					{#if owned}
						{@render item(words.duplicateTable, () => run(duplicate))}
					{/if}
					{#if view?.type === 'grid'}
						{@render item(words.fitAll, () => run(fitAll))}
					{/if}
					{#if publishable}
						{@render item(publishWords.publish, () => run(() => (publishing = true)))}
					{/if}
					{#if adds}
						{@render item(words.importHere, () => run(importHere))}
					{/if}
					{#if view !== undefined}
						{@render item(words.exportCsv, () => run(exportHere))}
					{/if}
					{#if owned}
						{@render item(viewWords.newViewOf(viewLabel('list')), () => run(addList))}
					{/if}
				</div>
			</Disclosure>
			{#if owned}
				{@render item(words.deleteTable, remove)}
			{:else if guest}
				{@render item(shareWords.leave, () => run(() => (leaving = true)))}
			{/if}
			<a
				href={SETTINGS}
				class="inline-flex h-control items-center rounded-box px-3 font-medium text-ink-2 transition-colors motion hover:bg-tint hover:text-ink"
				onclick={() => (open = false)}
			>
				{shellWords.settings}
			</a>
		</div>
	</Dialog>
{/if}

{#if view !== undefined}
	<PublishDialog bind:open={publishing} {view} />
{/if}
<ShareDialog bind:open={sharing} {table} />
<LeaveTableDialog bind:open={leaving} {table} />
