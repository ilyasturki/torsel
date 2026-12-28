<script lang="ts">
	import { goto } from '$app/navigation';

	import { request } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { refusedOffline } from '#lib/client/events.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { downloadCsv, shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { duplicateTable } from '#lib/core/duplicate.ts';
	import { numberedName } from '#lib/core/names.ts';
	import type { TableDef, ViewDef, ViewType } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { names, screens } from '#lib/i18n/names.ts';
	import { publish as publishWords } from '#lib/i18n/publish.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import type { IconName } from '#lib/ui/Icon.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import MenuSeparator from '#lib/ui/MenuSeparator.svelte';
	import MenuSub from '#lib/ui/MenuSub.svelte';
	import Row from '#lib/ui/Row.svelte';

	import DeleteTableDialog from './DeleteTableDialog.svelte';
	import LeaveTableDialog from './LeaveTableDialog.svelte';
	import MoveDialog from './MoveDialog.svelte';
	import ShareDialog from './ShareDialog.svelte';
	import { VIEW_TYPES, addView, viewIcon } from './views.ts';

	type Item = {
		label: string;
		icon: IconName;
		act: () => void;
		/** What it opens takes the focus the closing menu would hand back. */
		hands?: boolean;
	};

	/** The order "New display" lists them in. */
	const TYPES: ViewType[] = ['grid', 'list', 'chart', 'entry'];

	let {
		open = $bindable(false),
		anchor = null,
		table,
		view,
		views
	}: {
		open?: boolean;
		anchor?: HTMLElement | null;
		table: TableDef;
		view?: ViewDef;
		views: ViewDef[];
	} = $props();

	let handed = false;
	let making = $state(false);
	let sharing = $state(false);
	let moving = $state(false);
	let leaving = $state(false);
	let deleting = $state(false);
	/** The views this account has on the web, whose link only it can take down. */
	let published = $state<string[]>([]);

	$effect(() => {
		if (!open) making = false;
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

	$effect(() => {
		if (!open || !me.account) return;
		return reach(
			() => request<{ view: string }[]>('/api/publications'),
			(listed) => (published = listed.map((item) => item.view)),
			() => undefined
		);
	});

	const online = $derived(views.filter((other) => published.includes(other.id)));

	const makes = $derived(
		VIEW_TYPES.map(({ id }) => id)
			.filter((type) => type !== 'entry' || !views.some((other) => other.type === 'entry'))
			.sort((one, other) => TYPES.indexOf(one) - TYPES.indexOf(other))
			.map((type): Item => ({
				label: screens[type],
				icon: viewIcon(type),
				act: () => addView(table.id, type)
			}))
	);

	const uses = $derived.by((): Item[] => {
		const items: Item[] = [];
		if (owned && me.account) {
			items.push({
				label: shareWords.share,
				icon: 'email',
				hands: true,
				act: () => (sharing = true)
			});
		}
		if (view !== undefined) {
			items.push({
				label: words.exportCsv,
				icon: 'arrow-up',
				act: () => downloadCsv(table.id, view.id)
			});
		}
		if (owned) {
			items.push(
				{ label: viewWords.duplicate, icon: 'copy', act: duplicate },
				{ label: homeWords.moveTo, icon: 'open', hands: true, act: () => (moving = true) }
			);
		}
		if (online.length > 0) {
			items.push({ label: publishWords.unpublish, icon: 'link', act: () => void unpublish() });
		}
		return items;
	});

	const last = $derived.by((): Item | null => {
		if (owned) return { label: words.deleteTable, icon: 'x', act: () => (deleting = true) };
		return guest ? { label: shareWords.leave, icon: 'x', act: () => (leaving = true) } : null;
	});

	const rename: Item = {
		label: common.rename,
		icon: 'pencil',
		hands: true,
		act: () => (shell.renamingTable = table.id)
	};

	function run(item: Item): void {
		handed = item.hands === true;
		open = false;
		item.act();
	}

	function keepHandedFocus(event: Event): void {
		if (handed) event.preventDefault();
		handed = false;
	}

	async function unpublish(): Promise<void> {
		const gone = online.map((other) => other.id);
		try {
			for (const id of gone) await request(`/api/publications/${id}`, { method: 'DELETE' });
		} catch (error) {
			refusedOffline('publish', error);
			showToast(publishWords.failed);
			return;
		}
		published = published.filter((id) => !gone.includes(id));
		showToast(publishWords.unpublished(table.name));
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
	{#each items as item (item.icon)}
		<MenuItem icon={item.icon} onSelect={() => run(item)}>{item.label}</MenuItem>
	{/each}
{/snippet}

{#snippet taps(items: Item[])}
	{#each items as item (item.icon)}
		<Row chevron={false} icon={item.icon} onclick={() => run(item)}>{item.label}</Row>
	{/each}
{/snippet}

{#if wide.current}
	<Menu bind:open {anchor} label={table.name} align="end" onCloseAutoFocus={keepHandedFocus}>
		{#if owned}
			{@render lines([rename])}
			<MenuSub icon="view-chart" label={viewWords.newDisplay}>{@render lines(makes)}</MenuSub>
			<MenuSeparator />
		{/if}
		{@render lines(uses)}
		{#if last !== null}
			<MenuSeparator />
			{@render lines([last])}
		{/if}
	</Menu>
{:else}
	<Dialog
		bind:open
		title={making ? viewWords.newDisplay : table.name}
		readFirst
		onCloseAutoFocus={keepHandedFocus}
	>
		<div class="-mx-4 flex flex-col items-stretch">
			{#if making}
				{@render taps(makes)}
			{:else}
				{#if owned}
					{@render taps([rename])}
					<Row icon="view-chart" onclick={() => (making = true)}>{viewWords.newDisplay}</Row>
					<div class="h-2 border-y border-rule bg-band"></div>
				{/if}
				{@render taps(uses)}
				{#if last !== null}
					<div class="h-2 border-y border-rule bg-band"></div>
					{@render taps([last])}
				{/if}
			{/if}
		</div>
	</Dialog>
{/if}

<ShareDialog bind:open={sharing} {table} />
<MoveDialog bind:open={moving} table={table.id} />
<LeaveTableDialog bind:open={leaving} {table} />
<DeleteTableDialog bind:open={deleting} {table} />
