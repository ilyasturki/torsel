<script lang="ts">
	import { atSpentGuard, followBack } from '#lib/client/back.ts';
	import { onMount, untrack } from 'svelte';

	import { dev } from '$app/env';
	import { afterNavigate, goto, preloadCode } from '$app/navigation';
	import { page } from '$app/state';

	import { app } from '#lib/client/app.svelte.ts';
	import { assistant, checkAvailability, resumeThread } from '#lib/client/assistant.svelte.ts';
	import { watchNewRows } from '#lib/client/autofill.svelte.ts';
	import { draftKeys, dropDraft, readDraft } from '#lib/client/drafts.ts';
	import { tableBySlug, viewBySlug } from '#lib/client/directory.svelte.ts';
	import { gridJump } from '#lib/client/grid.svelte.ts';
	import { watchLeaving } from '#lib/client/leaving.ts';
	import { AUTHORIZE, HOME, LOGIN, SETTINGS, tableUrl } from '#lib/client/nav.ts';
	import { visitTable } from '#lib/client/place.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import {
		createTable,
		isTyping,
		logTo,
		pastedCells,
		shell,
		startTable
	} from '#lib/client/shell.svelte.ts';
	import { considerMove, move } from '#lib/client/move.svelte.ts';
	import { caughtUp, followOtherTabs, sendOnLeaving, sync } from '#lib/client/sync.svelte.ts';
	import { redoChange, showToast, undoChange } from '#lib/client/toast.svelte.ts';
	import { lastLogged } from '#lib/core/figure.ts';
	import { common } from '#lib/i18n/common.ts';
	import { markDocumentLocale } from '#lib/i18n/runtime.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { table as tableWords } from '#lib/i18n/table.ts';
	import { viewName } from '#lib/i18n/names.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import Logo from '#lib/ui/Logo.svelte';
	import { roomy, wide } from '#lib/ui/media.svelte.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import { focus, secondary } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import AnswerBar from '#lib/views/AnswerBar.svelte';
	import AskPanel from '#lib/views/AskPanel.svelte';
	import HomeMenu from '#lib/views/HomeMenu.svelte';
	import LogSheet from '#lib/views/LogSheet.svelte';
	import NameSheet from '#lib/views/NameSheet.svelte';
	import ImportSheet from '#lib/views/ImportSheet.svelte';
	import { shownView } from '#lib/views/pin.svelte.ts';
	import RowSheet from '#lib/views/RowSheet.svelte';
	import SyncStatus from '#lib/views/SyncStatus.svelte';
	import TableMenu from '#lib/views/TableMenu.svelte';
	import TableSwitcher from '#lib/views/TableSwitcher.svelte';
	import TableTitle from '#lib/views/TableTitle.svelte';
	import Toast from '#lib/views/Toast.svelte';
	import ViewSheet from '#lib/views/ViewSheet.svelte';
	import ViewTabs from '#lib/views/ViewTabs.svelte';
	import RulesButton from '#lib/views/RulesButton.svelte';
	import RulesEditor from '#lib/views/RulesEditor.svelte';
	import Drawer from '#lib/ui/Drawer.svelte';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';

	let { children } = $props();

	const SCREENS = [
		'/app',
		'/app/settings',
		'/app/t/[table]/[[view]]',
		'/app/invitation/[id]',
		'/app/login',
		'/app/login/link',
		'/app/authorize'
	] as const;

	markDocumentLocale();

	onMount(followOtherTabs);

	// A change takes the offer back until it is up: asked after each exchange, never before this page's first.
	$effect(() => {
		void app.version;
		void me.account;
		move.offered = false;
	});
	$effect(() => {
		void sync.at;
		if (sync.pulled && sync.movedTo !== null && sync.status === 'idle' && me.account)
			void considerMove();
	});

	// A screen's code asked for once the network is gone is the error screen.
	onMount(() => {
		for (const route of SCREENS) preloadCode(route).catch(() => {});
	});

	onMount(watchNewRows);

	onMount(() => watchLeaving(sendOnLeaving));

	onMount(() => {
		if (!dev && !import.meta.env.APP_BUILD && 'serviceWorker' in navigator) {
			// Scope `/app`, no trailing slash: it covers `/app` itself and leaves `/` uncontrolled.
			navigator.serviceWorker
				.register('/service-worker.js', { type: 'module', scope: '/app' })
				.catch((error: unknown) => console.warn('no offline shell:', error));
		}
	});

	onMount(followBack);

	onMount(() => {
		if (!import.meta.env.APP_BUILD) return;
		const listening = import('@capacitor/app').then(({ App }) =>
			App.addListener('backButton', ({ canGoBack }) => {
				if (canGoBack && !atSpentGuard()) history.back();
				// Not exitApp: the process, and with it what is typed, stays.
				else void App.minimizeApp();
			})
		);
		return () => void listening.then((handle) => handle.remove());
	});

	const bare = $derived(
		page.url.pathname === LOGIN ||
			page.url.pathname.startsWith(`${LOGIN}/`) ||
			page.url.pathname === AUTHORIZE
	);
	const onSettings = $derived(page.url.pathname === SETTINGS);

	let beforeSettings = $state(HOME);

	afterNavigate(({ from, to }) => {
		const was = from?.url;
		if (to?.url?.pathname === SETTINGS && was && was.pathname !== SETTINGS) {
			beforeSettings = was.pathname + was.search;
		}
	});
	const tableId = $derived(
		page.params.table === undefined ? null : (tableBySlug(page.params.table) ?? null)
	);

	const table = $derived.by(() => {
		void app.version;
		return tableId === null ? undefined : app.ws.table(tableId);
	});

	// The home's buttons on a table's address would take a tap, then go when the table lands.
	const arriving = $derived(
		page.params.table !== undefined && table === undefined && !(app.ready && caughtUp())
	);

	const views = $derived.by(() => {
		void app.version;
		return table === undefined ? [] : app.ws.views(table.id);
	});

	// A row typed into and not saved when the page went comes back in its sheet.
	const shownTable = $derived(table?.id);
	let resumed = $state<{ table: string; row: string }>();
	let resuming = $state(false);

	// Not before the server has been asked: the row may have changed on another device.
	const askable = $derived(caughtUp());

	let waiting = $state<string[]>([]);

	// A sheet closes, or stays open, on the table it opened on, whichever is shown by then.
	let newRowTable = $state<string>();

	$effect.pre(() => {
		if (shell.newRow) newRowTable = untrack(() => shownTable);
	});

	$effect(() => {
		void shownTable;
		return () => {
			resuming = false;
		};
	});

	$effect(() => {
		const id = shownTable;
		if (id === undefined || !askable) return;
		waiting = untrack(() =>
			draftKeys(`row.${id}.`).filter((key) => !shell.rowSheets.includes(key))
		);
	});

	// One sheet at a time: the next comes back once the one on screen has closed.
	$effect(() => {
		if (shownTable === undefined || waiting.length === 0) return;
		if (shell.rowSheets.length > 0 || shell.newRow || resuming) return;
		const [key, ...rest] = waiting;
		waiting = rest;
		if (readDraft(key) === null) return;
		const row = key.slice(`row.${shownTable}.`.length);
		if (row === '') shell.newRow = true;
		else if (app.ws.live(row) === undefined) dropDraft(key);
		else {
			resumed = { table: shownTable, row };
			resuming = true;
		}
	});

	const adds = $derived.by(() => {
		void app.version;
		return table !== undefined && app.canAddRows(table.id);
	});

	const view = $derived.by(() => {
		if (table === undefined) return undefined;
		const segment = page.params.view;
		const requested = segment === undefined ? undefined : viewBySlug(table.id, segment);
		return shownView(table.id, views, requested);
	});

	$effect(() => {
		void me.account;
		if (sync.status !== 'offline') void checkAvailability();
	});

	const askOff = $derived(sync.status === 'offline');
	// A server last seen with an assistant draws Ask while the session is still being asked.
	const booting = $derived(me.account === undefined && sync.status === 'idle');
	const askShown = $derived(
		(assistant.available === true && (!!me.account || booting)) ||
			(askOff && assistant.available === null && !!me.account)
	);
	// Not offered yet: the place is held, so nothing beside it moves when the answer lands.
	const askHeld = $derived(!askShown && me.account !== null && assistant.available !== false);

	$effect(() => {
		if (assistant.available === true && me.account) {
			void resumeThread();
		}
	});

	$effect(() => {
		if (table !== undefined && view !== undefined) {
			visitTable(table.id, view.id);
		}
	});

	const onTable = $derived(table !== undefined);

	const noTables = $derived.by(() => {
		void app.version;
		return app.ws.everyBase().every((base) => app.ws.tables(base.id).length === 0);
	});

	// What the phone's + offers to log, in the home's order.
	const loggable = $derived.by(() => {
		void app.version;
		return app.ws
			.everyBase()
			.flatMap((base) => lastLogged(app.ws, base.id))
			.filter((candidate) => app.canAddRows(candidate.id));
	});
	let choosing = $state(false);
	// Entry and a source table keep New row's slot, empty, so the tools beside it stay put.
	const noNewRow = $derived(view?.type === 'entry' || !adds);

	const rowCount = $derived.by(() => {
		void app.version;
		return table === undefined ? 0 : app.ws.rows(table.id).length;
	});

	const heading = $derived(table?.name ?? (onSettings ? words.settings : words.tables));

	let asking = $state(false);
	const answering = $derived(
		!roomy.current &&
			!asking &&
			!!me.account &&
			assistant.answer !== null &&
			assistant.answer.thread === assistant.id &&
			assistant.answer.rows === app.rowsAdded
	);
	let menuOpen = $state(false);
	let menuAnchor = $state<HTMLElement | null>(null);
	let viewSettings = $state(false);
	let rulesSheet = $state<'filter' | 'colors' | null>(null);
	let rulesPanel = $state<HTMLElement | null>(null);
	let settingsView = $state<string | null>(null);

	function openViewSettings(viewId: string | null): void {
		settingsView = viewId;
		viewSettings = true;
	}
	let dropping = $state(false);

	function hasFiles(event: DragEvent): boolean {
		return event.dataTransfer?.types.includes('Files') === true;
	}

	function ondragover(event: DragEvent): void {
		if (!bare && hasFiles(event)) {
			event.preventDefault();
			dropping = true;
		}
	}

	function ondrop(event: DragEvent): void {
		dropping = false;
		const file = event.dataTransfer?.files[0];
		if (!bare && file !== undefined) {
			event.preventDefault();
			shell.importing = { file, into: table?.id ?? null };
		}
	}

	/** Cells pasted where no grid cell took them start a table, or fill an empty one. */
	function onpaste(event: ClipboardEvent): void {
		if (
			event.defaultPrevented ||
			isTyping(event.target) ||
			document.querySelector('[role=dialog]')
		) {
			return;
		}
		const onHome = page.url.pathname === HOME;
		if ((table !== undefined && rowCount === 0) || onHome) {
			const text = pastedCells(event);
			if (text !== null) {
				event.preventDefault();
				shell.importing = { text, into: table?.id ?? null };
			}
		}
	}

	function onkeydown(event: KeyboardEvent): void {
		const typing = isTyping(event.target);
		const command = event.metaKey || event.ctrlKey;

		if (command && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			if (askOff && !asking) showToast(words.askOffline);
			else asking = !asking;
		} else if (command && !event.altKey && event.key.toLowerCase() === 'p') {
			event.preventDefault();
			shell.switching = !shell.switching;
		} else if (!typing && command && event.key.toLowerCase() === 'z' && !event.shiftKey) {
			event.preventDefault();
			undoChange();
		} else if (
			!typing &&
			command &&
			((event.key.toLowerCase() === 'z' && event.shiftKey) || event.key.toLowerCase() === 'y')
		) {
			event.preventDefault();
			redoChange();
		} else if (event.altKey && !command && /^[1-9]$/u.test(event.key) && table !== undefined) {
			const next = views[Number(event.key) - 1];
			if (next !== undefined) {
				event.preventDefault();
				void goto(tableUrl(table.id, next.id));
			}
		}
	}
</script>

<svelte:head>
	<title>{table === undefined && !onSettings ? 'Torsel' : `${heading} · Torsel`}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<svelte:window
	onbeforeunload={(event) => {
		if (app.saveFailed) event.preventDefault();
	}}
	{onkeydown}
	{onpaste}
	{ondragover}
	{ondrop}
	ondragleave={(event) => {
		if (event.relatedTarget === null) dropping = false;
	}}
/>

{#if bare}
	{@render children()}
{:else}
	<div class="relative flex h-dvh flex-col overflow-clip pt-safe">
		<header class="flex shrink-0 flex-col px-gutter max-sm:pr-2">
			<div class="flex min-h-13 items-center gap-x-3 py-2.5 max-sm:gap-x-1">
				<Tooltip text={words.allTables}>
					{#snippet children(props)}
						<a
							{...props}
							href={HOME}
							class="shrink-0 rounded-box text-ink transition-colors motion hover:text-ink-2 pointer-coarse:relative pointer-coarse:z-10 pointer-coarse:-my-3.5 pointer-coarse:-mr-2.5 pointer-coarse:-ml-3.5 pointer-coarse:inline-grid pointer-coarse:size-control pointer-coarse:place-items-center pointer-fine:max-sm:mr-1 {focus}"
							aria-label={words.allTables}
						>
							<Logo class="size-4" />
						</a>
					{/snippet}
				</Tooltip>
				<div
					class="flex min-w-0 shrink items-center gap-2 lg:shrink-0 {arriving ? 'invisible' : ''}"
				>
					{#if table !== undefined}
						<TableTitle {table} rows={rowCount} />
						<span class="shrink-0 text-ink-3 max-lg:sr-only">{words.rowCount(rowCount)}</span>
					{:else}
						<h1 class="flex min-w-0" aria-label={heading}>
							<TableSwitcher name={heading} current={null} />
						</h1>
					{/if}
				</div>
				{#if table !== undefined}
					<span class="h-4 w-px shrink-0 bg-rule max-lg:hidden"></span>
					<div class="flex min-w-0 max-lg:hidden">
						<ViewTabs {table} {views} current={view} onsettings={openViewSettings} />
					</div>
					<div class="@container flex min-w-13 flex-1 basis-0 lg:hidden">
						<Menu label={viewWords.views}>
							{#snippet trigger(props)}
								<button
									{...props}
									type="button"
									data-view-menu
									aria-label={view === undefined ? undefined : viewName(view)}
									class="flex h-control min-w-0 items-center gap-1 rounded-box px-2 font-medium text-ink-2 transition-colors motion hover:text-ink {focus}"
								>
									{#if view !== undefined}
										<Icon name="view-{view.type}" class="size-4 shrink-0 @view-name:hidden" />
										<span class="hidden truncate @view-name:inline">{viewName(view)}</span>
									{/if}
									<Icon name="chevron-down" class="size-3.5 shrink-0 text-ink-3" />
								</button>
							{/snippet}
							{#each views as option (option.id)}
								<MenuItem
									checked={option.id === view?.id}
									onSelect={() => void goto(tableUrl(table.id, option.id))}
								>
									{viewName(option)}
								</MenuItem>
							{/each}
						</Menu>
					</div>
				{/if}
				<SyncStatus part={roomy.current ? 'all' : 'state'} />
				<div class="ml-auto flex shrink-0 items-center gap-1 {arriving ? 'invisible' : ''}">
					{#if table !== undefined}
						{#if view !== undefined && view.type !== 'entry'}
							<div class="flex items-center gap-1 max-sm:hidden">
								<RulesButton {view} />
							</div>
						{/if}
						<IconButton
							icon="more"
							label={common.more}
							onclick={(event) => {
								menuAnchor = event.currentTarget;
								menuOpen = !menuOpen;
							}}
						/>
						<Button
							variant="primary"
							class="max-sm:w-control max-sm:px-0 {noNewRow ? 'invisible' : ''}"
							aria-label={words.newRow}
							aria-hidden={noNewRow ? 'true' : undefined}
							tabindex={noNewRow ? -1 : undefined}
							onclick={() => {
								if (view?.type === 'grid') gridJump.blankRow += 1;
								else shell.newRow = true;
							}}
						>
							<Icon name="plus" class="size-4 sm:hidden" />
							<span class="max-sm:hidden">{words.newRow}</span>
						</Button>
					{:else if !onSettings}
						{#if !noTables}
							<div class="flex items-center gap-1 max-sm:hidden">
								<Button variant="ghost" onclick={() => (shell.importing = { into: null })}>
									{homeWords.importFile}
								</Button>
								<Button onclick={() => startTable()}>{homeWords.newTable}</Button>
							</div>
						{/if}
						<HomeMenu />
						{#if loggable.length > 0}
							<Button
								variant="primary"
								class="w-control px-0 sm:hidden"
								aria-label={homeWords.log}
								onclick={() => {
									if (loggable.length === 1) logTo(loggable[0].id);
									else choosing = true;
								}}
							>
								<Icon name="plus" class="size-4" />
							</Button>
						{/if}
					{/if}
					{#if !onSettings}<span class="mx-1 h-4 w-px shrink-0 bg-rule max-sm:hidden"></span>{/if}
					<div class="contents {onTable ? 'max-sm:hidden' : ''}">
						{#if askShown || askHeld}
							<Tooltip
								text={askOff ? words.askOffline : undefined}
								shortcut={askOff ? undefined : keys('mod', 'k')}
							>
								{#snippet children(props)}
									<Button
										{...props}
										class="aria-disabled:text-ink-3 {asking ? 'bg-button-hover' : ''} {askHeld
											? 'invisible'
											: ''}"
										aria-pressed={askOff ? undefined : asking}
										aria-disabled={askOff}
										onclick={() => (askOff ? showToast(words.askOffline) : (asking = !asking))}
									>
										{words.ask}
									</Button>
								{/snippet}
							</Tooltip>
						{/if}
						{#if table === undefined}
							<a
								href={onSettings ? beforeSettings : SETTINGS}
								class="inline-grid h-control items-center rounded-box px-3 font-medium transition-colors motion {secondary} {focus} {onSettings
									? ''
									: 'max-sm:hidden'}"
								onclick={(event) => {
									// The second click of a double-click lands here once Settings has opened.
									if (onSettings && event.detail > 1) event.preventDefault();
								}}
							>
								<span class="col-start-1 row-start-1 {onSettings ? 'invisible max-sm:hidden' : ''}">
									{words.settings}
								</span>
								<span class="col-start-1 row-start-1 {onSettings ? '' : 'invisible'}">
									{common.back}
								</span>
							</a>
						{/if}
					</div>
				</div>
			</div>
			{#if !roomy.current}<SyncStatus part="problem" />{/if}
		</header>

		<div
			class="relative flex min-h-0 flex-1 px-gutter pt-3 pb-5 max-sm:p-0 {answering
				? ''
				: 'max-sm:pb-safe'}"
		>
			<main
				class="isolate min-w-0 flex-1 overflow-auto rounded-panel bg-raised transition-[margin] motion-slow max-sm:rounded-none {asking
					? 'lg:mr-ask-clear'
					: ''} {dropping ? 'ring-2 ring-accent ring-inset' : 'ring-1 ring-frame max-sm:ring-0'}"
			>
				{@render children()}
			</main>
			{#if assistant.available && me.account}
				<AskPanel bind:open={asking} table={table ?? null} view={view ?? null} />
			{/if}
		</div>

		{#if answering}
			<div class="max-sm:pb-safe">
				<AnswerBar onopen={() => (asking = true)} />
			</div>
		{/if}

		<Toast />
	</div>

	<ImportSheet />

	{#if table !== undefined}
		<TableMenu
			bind:open={menuOpen}
			anchor={menuAnchor}
			{table}
			{view}
			onask={askShown ? () => (asking = true) : undefined}
			{askOff}
			onviewsettings={() => openViewSettings(view?.id ?? null)}
			onrules={view === undefined || view.type === 'entry'
				? undefined
				: (kind) => (rulesSheet = kind)}
		/>
		{#if view !== undefined && wide.current}
			<!-- From "…", which it hangs from: the header keeps no button for colours. -->
			<Popover
				bind:open={
					() => rulesSheet !== null,
					(open) => {
						if (!open) rulesSheet = null;
					}
				}
				bind:ref={rulesPanel}
				anchor={menuAnchor}
				side="bottom"
				align="end"
				role="dialog"
				aria-label={ruleWords.colors}
				tabindex={-1}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					rulesPanel?.focus();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					menuAnchor?.focus();
				}}
				class="z-40 flex w-xl max-w-full flex-col gap-2 p-3"
			>
				<span class="text-sm font-medium text-ink-2">{ruleWords.colors}</span>
				{#if rulesSheet !== null}<RulesEditor viewId={view.id} kind={rulesSheet} />{/if}
			</Popover>
		{:else if view !== undefined}
			<Drawer
				open={rulesSheet !== null}
				title={rulesSheet === 'colors' ? ruleWords.colors : ruleWords.filter}
				onclose={() => (rulesSheet = null)}
			>
				{#if rulesSheet !== null}<RulesEditor viewId={view.id} kind={rulesSheet} />{/if}
			</Drawer>
		{/if}
		{#if settingsView !== null}
			<ViewSheet bind:open={viewSettings} tableId={table.id} viewId={settingsView} />
		{/if}
		<RowSheet bind:open={shell.newRow} tableId={newRowTable ?? table.id} />
		<RowSheet bind:open={resuming} tableId={resumed?.table ?? table.id} rowId={resumed?.row} />
	{:else}
		<LogSheet bind:open={choosing} tables={loggable} />
		{#if shell.addingTo !== null}
			<RowSheet bind:open={shell.newRow} tableId={shell.addingTo} />
		{/if}
	{/if}
{/if}

<NameSheet
	bind:open={
		() => shell.askingTable !== null,
		(open) => {
			if (!open) shell.askingTable = null;
		}
	}
	title={homeWords.newTable}
	placeholder={tableWords.tableName}
	onsave={(name) => createTable(name, shell.askingTable?.base)}
	onpaste={(event) => {
		const text = pastedCells(event);
		if (text === null) return;
		event.preventDefault();
		shell.askingTable = null;
		shell.importing = { text, into: null };
	}}
/>
