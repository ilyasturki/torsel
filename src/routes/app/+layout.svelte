<script lang="ts">
	import { followAppBack, keepScreen, screenLanded } from '#lib/client/app-back.ts';
	import { followBack, goUp } from '#lib/client/back.ts';
	import { onMount, untrack } from 'svelte';

	import { dev } from '$app/env';
	import { afterNavigate, beforeNavigate, goto, preloadCode } from '$app/navigation';
	import { page } from '$app/state';

	import { app } from '#lib/client/app.svelte.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { assistant, checkAvailability, resumeThread } from '#lib/client/assistant.svelte.ts';
	import { watchNewRows } from '#lib/client/autofill.svelte.ts';
	import { anothersHere, draftKeys, dropDraft, readDraft } from '#lib/client/drafts.ts';
	import { openedScreen, record, took, watchEvents } from '#lib/client/events.ts';
	import { openingView, tableBySlug, viewBySlug } from '#lib/client/directory.svelte.ts';
	import { folding, gridJump } from '#lib/client/grid.svelte.ts';
	import { watchLeaving } from '#lib/client/leaving.ts';
	import { followMoves } from '#lib/client/moves.ts';
	import { AUTHORIZE, HOME, INVITATION, LOGIN, SETTINGS, tableUrl } from '#lib/client/nav.ts';
	import { returnTarget, signInPath } from '#lib/core/return-path.ts';
	import { visitTable, visitView } from '#lib/client/place.ts';
	import {
		DRAGGED_TABLE,
		moveSpace,
		moveToSpace,
		nameSpace,
		NEW_SPACE,
		showSpace,
		shownSpace,
		typing
	} from '#lib/client/space.svelte.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { isTyping, pastedCells, shell } from '#lib/client/shell.svelte.ts';
	import { considerMove, considerOnlyHere, move, retractMove } from '#lib/client/move.svelte.ts';
	import { caughtUp, followOtherTabs, sendOnLeaving, sync } from '#lib/client/sync.svelte.ts';
	import { redoChange, sheets, showToast, undoChange } from '#lib/client/toast.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import { markDocumentLocale } from '#lib/i18n/runtime.ts';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { table as tableWords } from '#lib/i18n/table.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import { choiceOf, togglePlain } from '#lib/views/wide-choice.svelte.ts';
	import type { Screen } from '#lib/core/events.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import { focus, linkButton } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import AnswerBar from '#lib/views/AnswerBar.svelte';
	import AskPanel from '#lib/views/AskPanel.svelte';
	import Entry from '#lib/views/Entry.svelte';
	import SpaceActions from '#lib/views/SpaceActions.svelte';
	import OtherAccount from '#lib/views/OtherAccount.svelte';
	import ImportSheet from '#lib/views/ImportSheet.svelte';
	import { shownView } from '#lib/views/pin.svelte.ts';
	import KeySheet from '#lib/views/KeySheet.svelte';
	import Reconnect from '#lib/views/Reconnect.svelte';
	import RowSheet from '#lib/views/RowSheet.svelte';
	import SignInSheet from '#lib/views/SignInSheet.svelte';
	import SyncStatus from '#lib/views/SyncStatus.svelte';
	import TableMenu from '#lib/views/TableMenu.svelte';
	import TableSwitcher from '#lib/views/TableSwitcher.svelte';
	import TableTitle from '#lib/views/TableTitle.svelte';
	import ViewTabs from '#lib/views/ViewTabs.svelte';
	import Toast from '#lib/views/Toast.svelte';
	import RulesButton from '#lib/views/RulesButton.svelte';
	import RulesEditor from '#lib/views/RulesEditor.svelte';
	import SearchPanel from '#lib/views/SearchPanel.svelte';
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
	followMoves();

	onMount(followOtherTabs);

	// Asked after each exchange, never before this page's first.
	$effect(() => {
		void app.version;
		void me.account;
		untrack(retractMove);
	});
	$effect(() => {
		void sync.at;
		// A discarded draft changes no record, so no sync follows.
		void shell.rowSheets.length;
		if (sync.pulled && sync.movedTo !== null && sync.status === 'idle' && me.account)
			void considerMove();
	});
	$effect(() => {
		void app.version;
		void sync.movedTo;
		void me.account;
		if (app.ready) untrack(() => void considerOnlyHere());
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

	onMount(watchEvents);

	// A sign-in link opens the sheet over the screen it was pressed on.
	let signingOver = $state<{ to: string | null }>();
	const signInRoute = $derived(page.url.pathname === LOGIN);
	const signing = $derived(signInRoute || signingOver !== undefined);

	let leftAt = 0;
	beforeNavigate(({ from, to, type, cancel }) => {
		if (type === 'link' && to?.url.pathname === LOGIN && !bare && !signInRoute) {
			cancel();
			signingOver = { to: to.url.searchParams.get('to') };
			return;
		}
		leftAt = performance.now();
		if (from) keepScreen(from.url.pathname);
	});
	afterNavigate(() => {
		screenLanded();
		if (leftAt > 0) took('screen', performance.now() - leftAt);
		leftAt = 0;
	});

	let started = false;
	$effect(() => {
		if (!app.ready || started) return;
		started = true;
		untrack(() => took('start', performance.now()));
	});

	onMount(() => (import.meta.env.APP_BUILD ? followAppBack() : undefined));

	const bare = $derived(
		page.url.pathname.startsWith(`${LOGIN}/`) || page.url.pathname === AUTHORIZE
	);
	const onSettings = $derived(page.url.pathname === SETTINGS);
	// The store is another account's: nothing of it is drawn, and nothing is written to it.
	const sealed = $derived(
		!app.saveFailed &&
			(me.account === undefined || me.claiming
				? anothersHere()
				: me.account !== null && sync.status === 'other-account')
	);

	let beforeSettings = $state(HOME);

	afterNavigate(({ from, to }) => {
		const was = from?.url;
		if (to?.url?.pathname === SETTINGS && was && was.pathname !== SETTINGS) {
			beforeSettings = was.pathname + was.search;
		}
	});
	const tableId = $derived(
		sealed || page.params.table === undefined ? null : (tableBySlug(page.params.table) ?? null)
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
			panelFor = null;
			resuming = false;
		};
	});

	$effect(() => {
		const id = shownTable;
		void shell.reopen;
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
	// A form that has nothing to add yet takes no Add, and no empty bar for it.
	const formHidden = $derived(view?.type === 'entry' && shell.form?.hidden === true);
	const askShown = $derived(
		(assistant.available === true && (me.account !== undefined || booting)) ||
			(askOff && assistant.available === null && !!me.account)
	);
	// Not offered yet: the place is held, so nothing beside it moves when the answer lands.
	const askHeld = $derived(
		!askShown && assistant.available !== false && !(askOff && me.account === null)
	);

	$effect(() => {
		if (assistant.available === true && me.account && !sealed) {
			void resumeThread();
		}
	});

	$effect(() => {
		if (table !== undefined && view !== undefined) {
			visitTable(table.id);
			const shown = view;
			untrack(() => visitView(shown));
			if (app.ws.base(table.space)?.role === null) showSpace(table.space);
		}
	});

	// On a computer the Add button is the form: it is no display beside the rows.
	const displays = $derived(wide.current ? views.filter((other) => other.type !== 'entry') : views);
	const owned = $derived.by(() => {
		void app.version;
		return table !== undefined && app.owns(table.id);
	});
	const spaces = $derived.by(() => {
		void app.version;
		return app.ws.bases();
	});
	const inSpace = $derived.by(() => {
		void app.version;
		return app.ws.everyBase().find((other) => other.id === table?.space)?.name;
	});
	const onHome = $derived(page.url.pathname === HOME || page.url.pathname === LOGIN);
	const offerSignIn = $derived(me.account === null && onHome);
	const tabbed = $derived(onHome && spaces.length > 0);
	let heldSpace = $state<string | null>(null);
	let holdingSpace = $state(false);
	let spaceAnchor = $state<HTMLElement | null>(null);

	const up = $derived.by((): { href: string; label: string } | null => {
		if (onSettings) return { href: beforeSettings, label: common.back };
		if (table === undefined && page.params.table === undefined) return null;
		return { href: HOME, label: words.allTables };
	});

	const SCREEN_OF = { entry: 'form', grid: 'grid', list: 'list', chart: 'chart' } as const;
	const screen = $derived.by((): Screen | undefined => {
		if (onSettings) return 'settings';
		if (page.url.pathname === HOME) return 'home';
		if (view !== undefined) return SCREEN_OF[view.type];
		if (page.params.table !== undefined) return undefined;
		if (page.url.pathname === AUTHORIZE) return 'authorize';
		if (page.url.pathname.startsWith(LOGIN)) return 'login';
		return page.url.pathname.startsWith(INVITATION) ? 'invitation' : 'other';
	});
	// A view reached is one screen, whatever its address is renamed to under it.
	const onScreen = $derived(screen === undefined ? undefined : `${screen} ${view?.id ?? ''}`);
	$effect(() => {
		if (onScreen === undefined) return;
		untrack(() => openedScreen(screen as Screen));
	});

	function add(): void {
		if (table === undefined) return;
		const form = views.find((other) => other.type === 'entry');
		if (view?.type === 'entry') shell.form?.add();
		else if (wide.current) {
			asking = false;
			panelFor = panel ? null : table.id;
		} else if (form !== undefined) void goto(tableUrl(table.id, form.id));
		else if (view?.type === 'grid') gridJump.blankRow += 1;
		else shell.newRow = true;
	}

	// The table whose form is open beside it, on a computer.
	let panelFor = $state<string | null>(null);
	const panel = $derived(
		wide.current && adds && panelFor === table?.id && view !== undefined && view.type !== 'entry'
	);
	// A table without a form of its own gets one box per column.
	const panelView = $derived.by((): ViewDef | undefined => {
		if (table === undefined) return undefined;
		return (
			views.find((other) => other.type === 'entry') ?? {
				id: table.id,
				base: table.space,
				table: table.id,
				name: '',
				type: 'entry',
				order: 0,
				config: { match: [] }
			}
		);
	});

	const rowCount = $derived.by(() => {
		void app.version;
		return table === undefined ? 0 : app.ws.rows(table.id).length;
	});

	const heading = $derived.by(() => {
		void app.version;
		if (table !== undefined) return table.name;
		if (onSettings) {
			// Before the server answers, the store says whether it is an account's.
			const account = me.account === undefined ? sync.owned : me.account !== null;
			return account ? settingsWords.accountTitle : settingsWords.deviceTitle;
		}
		const only = onHome ? spaces.find((space) => space.id === shownSpace()) : undefined;
		return only?.name ?? words.tables;
	});

	let asking = $state(false);
	const answering = $derived(
		!wide.current &&
			!asking &&
			!!me.account &&
			assistant.answer !== null &&
			assistant.answer.thread === assistant.id &&
			assistant.answer.rows === app.rowsAdded
	);
	$effect(() => {
		if (asking) untrack(() => record('assistant_opened', {}));
	});
	$effect(() => {
		if (shell.draft !== null) asking = true;
	});
	$effect(() => {
		if (asking) panelFor = null;
	});

	// Kept past the page Google leaves: signing in from the assistant comes back to it.
	const REOPEN = 'torsel.ask';
	$effect(() => {
		if (signing && asking && !me.account) sessionStorage.setItem(REOPEN, '1');
	});
	$effect(() => {
		if (!me.account || sessionStorage.getItem(REOPEN) === null) return;
		sessionStorage.removeItem(REOPEN);
		asking = true;
	});

	// `decodeURIComponent` throws on a hand-written `%`.
	const lenientDecode = (segment: string) => new URLSearchParams(`s=${segment}`).get('s') ?? '';

	function closeSignIn(): void {
		signingOver = undefined;
		sessionStorage.removeItem(REOPEN);
		if (!signInRoute) return;
		const target = returnTarget(page.url.searchParams.get('to'));
		const slug = /^\/app\/t\/([^/?#]+)/u.exec(target)?.[1];
		// These send a visitor with no account straight back to the sheet.
		const bounces =
			target.startsWith(INVITATION) ||
			target.startsWith(AUTHORIZE) ||
			(slug !== undefined && tableBySlug(lenientDecode(slug)) === undefined);
		void goto(bounces ? HOME : target, { replaceState: true });
	}

	// The panel covers a phone's whole screen; behind a sheet's scrim, a toast inside it is unseen.
	const docked = $derived(
		asking && !wide.current && !!assistant.available && !!me.account && sheets.open === 0
	);
	type Rules = NonNullable<typeof shell.rules>;
	let menuOpen = $state(false);
	let menuAnchor = $state<HTMLElement | null>(null);
	let menuPlace = $state<HTMLElement>();
	let searchPlace = $state<HTMLElement>();
	let rulesSheet = $state<Rules | null>(null);
	let rulesShown = $state<Rules>('filter');
	let rulesPanel = $state<HTMLElement | null>(null);

	const RULES: Record<Rules, string> = $derived({
		filter: ruleWords.filterAndSort,
		colors: ruleWords.colors
	});

	function openRules(kind: Rules): void {
		rulesShown = kind;
		rulesSheet = kind;
	}

	const viewId = $derived(view?.id);
	$effect(() => {
		void viewId;
		rulesSheet = null;
	});

	$effect(() => {
		const kind = shell.rules;
		if (kind !== null) {
			untrack(() => {
				shell.rules = null;
				openRules(kind);
			});
		}
	});
	let dropping = $state(false);

	function hasFiles(event: DragEvent): boolean {
		return event.dataTransfer?.types.includes('Files') === true;
	}

	function ondragover(event: DragEvent): void {
		if (!bare && !sealed && hasFiles(event)) {
			event.preventDefault();
			dropping = true;
		}
	}

	function ondrop(event: DragEvent): void {
		dropping = false;
		const file = event.dataTransfer?.files[0];
		if (!bare && !sealed && file !== undefined) {
			event.preventDefault();
			shell.importing = { file, into: table?.id ?? null };
		}
	}

	/** Cells pasted where no grid cell took them start a table, or fill an empty one. */
	function onpaste(event: ClipboardEvent): void {
		if (
			sealed ||
			event.defaultPrevented ||
			isTyping(event.target) ||
			document.querySelector('[role=dialog]')
		) {
			return;
		}
		if ((table !== undefined && rowCount === 0) || onHome) {
			const text = pastedCells(event);
			if (text !== null) {
				event.preventDefault();
				shell.importing = { text, into: table?.id ?? null };
			}
		}
	}

	function onkeydown(event: KeyboardEvent): void {
		if (sealed) return;
		const typing = isTyping(event.target);
		const command = event.metaKey || event.ctrlKey;

		if (command && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			if (askOff && !asking) showToast(words.askOffline);
			else asking = !asking;
		} else if (event.key === 'Escape' && panel && !event.defaultPrevented && sheets.open === 0) {
			panelFor = null;
		} else if (command && !event.altKey && event.key.toLowerCase() === 'p') {
			event.preventDefault();
			if (table === undefined) shell.switching = !shell.switching;
			else shell.searching = !shell.searching;
		} else if (
			table !== undefined &&
			command &&
			!typing &&
			!event.altKey &&
			!event.shiftKey &&
			event.key.toLowerCase() === 'f' &&
			!(event.target as Element).closest('[role=dialog]')
		) {
			event.preventDefault();
			shell.searching = true;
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
			const next = displays[Number(event.key) - 1];
			if (next !== undefined) {
				event.preventDefault();
				void goto(tableUrl(table.id, next.id));
			}
		}
	}
</script>

<svelte:head>
	<title>{sealed || (table === undefined && !onSettings) ? 'Torsel' : `${heading} · Torsel`}</title>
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

{#snippet ask(short = false)}
	{#if askShown || askHeld}
		<Tooltip
			text={askOff ? words.askOffline : undefined}
			shortcut={askOff ? undefined : keys('mod', 'k')}
		>
			{#snippet children(props)}
				<Button
					{...props}
					class="shrink-0 aria-disabled:text-ink-3 {asking ? 'bg-button-hover' : ''} {askHeld
						? 'invisible'
						: ''}"
					aria-pressed={askOff ? undefined : asking}
					aria-disabled={askOff}
					onclick={() => (askOff ? showToast(words.askOffline) : (asking = !asking))}
				>
					<Icon name="spark" />
					<span class={short ? 'sr-only' : ''}>{words.ask}</span>
				</Button>
			{/snippet}
		</Tooltip>
	{/if}
{/snippet}

<SignInSheet
	open={signing}
	to={signingOver ? signingOver.to : page.url.searchParams.get('to')}
	refused={page.url.searchParams.get('error')}
	onclose={closeSignIn}
/>

{#if bare}
	{@render children()}
{:else if sealed}
	<OtherAccount />
{:else}
	<div class="relative flex h-dvh flex-col overflow-clip pt-safe" data-screen={view?.type ?? ''}>
		<header class="relative flex shrink-0 flex-col px-gutter">
			<div class="flex min-h-16 items-center gap-2 py-2 sm:min-h-14">
				{#if up !== null}
					<a
						data-push
						href={up.href}
						class="-ml-3 inline-flex size-control shrink-0 items-center justify-center rounded-box text-ink-3 transition-colors motion hover:bg-tint hover:text-ink {onSettings ||
						table === undefined
							? ''
							: 'sm:hidden'} {focus}"
						aria-label={up.label}
						onclick={goUp}
					>
						<Icon name="back" class="size-5" />
					</a>
				{/if}
				<div class="flex min-w-0 items-center gap-2 sm:max-w-1/2 {arriving ? 'invisible' : ''}">
					{#if table !== undefined}
						<nav data-push class="flex shrink-0 items-center gap-2 text-ink-3 max-sm:hidden">
							<Tooltip text={words.allTables}>
								{#snippet children(props)}
									<a
										{...props}
										href={HOME}
										aria-label={words.allTables}
										class="max-w-40 truncate rounded-box hover:text-ink {focus}"
									>
										{inSpace ?? words.tables}
									</a>
								{/snippet}
							</Tooltip>
							<Icon name="chevron" class="size-3" />
						</nav>
						<TableTitle {table} rows={rowCount} />
						<p class="sr-only">{words.rowCount(rowCount)}</p>
					{:else if tabbed}
						<h1 class="sr-only">{heading}</h1>
						<Tabs
							tabs={spaces}
							current={typing.space === NEW_SPACE ? undefined : shownSpace()}
							label={homeWords.spaces}
							onpick={showSpace}
							naming={typing.space}
							onrename={(id) => (typing.space = id)}
							onnamed={nameSpace}
							nameLabel={homeWords.spaceName}
							placeholder={homeWords.spacePlaceholder}
							onmove={wide.current ? moveSpace : undefined}
							onhold={(id, node) => {
								showSpace(id);
								heldSpace = id;
								spaceAnchor = node;
								holdingSpace = true;
							}}
							accepts={DRAGGED_TABLE}
							ondropon={(space, dragged) => moveToSpace(dragged, space)}
						/>
						<TableSwitcher name={heading} current={null} quiet />
					{:else if onSettings}
						<h1 class="min-w-0 truncate text-title font-semibold tight">{heading}</h1>
						<TableSwitcher name={heading} current={null} quiet />
					{:else}
						<h1 class="flex min-w-0" aria-label={heading}>
							<TableSwitcher name={heading} current={null} />
						</h1>
					{/if}
				</div>
				{#if wide.current && table !== undefined && displays.length > 1 && !arriving}
					<!-- The displays scroll: they give up their room before the table's name. -->
					<div class="-my-2 ml-3 flex min-w-16 shrink-[999] self-stretch">
						<ViewTabs tabs={displays} current={view?.id} {owned} />
					</div>
				{/if}
				<!-- Where the toasts show on a computer. -->
				<div class="flex h-control min-w-0 flex-1 items-start justify-end max-sm:contents">
					{#if !docked}<Toast raised={answering} />{/if}
				</div>
				<div
					data-reveal
					class="ml-auto flex shrink-0 items-center gap-2 max-sm:gap-1 {arriving
						? 'invisible'
						: ''}"
				>
					{#if wide.current}<SyncStatus />{/if}
					{#if onHome}
						{#if tabbed}
							<IconButton
								icon="more"
								label={common.more}
								variant="ink"
								onclick={(event) => {
									heldSpace = shownSpace() ?? null;
									spaceAnchor = event.currentTarget;
									holdingSpace = true;
								}}
							/>
						{/if}
						<a
							href={SETTINGS}
							class="inline-flex size-control shrink-0 items-center justify-center rounded-box text-ink transition-colors motion hover:bg-tint {focus}"
							aria-label={words.settings}
						>
							<Icon name="gear" />
						</a>
					{/if}
					{#if table !== undefined}
						{#if view !== undefined && wide.current}
							<RulesButton {view} onclick={() => openRules('filter')} />
						{/if}
						{#if wide.current && folding.table === table.id}
							{@const plain = choiceOf(table.id).plain}
							<IconButton
								icon="columns"
								label={plain ? gridWords.fewerColumns : gridWords.allColumns}
								variant="ink"
								pressed={plain}
								onclick={() => togglePlain(table.id)}
							/>
						{/if}
						<span bind:this={searchPlace} class="contents">
							<IconButton
								icon="search"
								label={viewWords.search}
								variant="ink"
								onclick={() => (shell.searching = true)}
							/>
						</span>
						{#if view !== undefined && view.type !== 'entry'}
							<IconButton
								icon="filter"
								label={ruleWords.filterAndSort}
								variant="ink"
								onclick={() => openRules('filter')}
							/>
						{/if}
						<span bind:this={menuPlace} class="contents">
							<IconButton
								icon="more"
								label={common.more}
								variant="ink"
								onclick={(event) => {
									menuAnchor = event.currentTarget;
									menuOpen = !menuOpen;
								}}
							/>
						</span>
						{#if adds && wide.current}
							<!-- A form carries its own button: the place stays, so what is beside it does not move. -->
							<Button
								variant={panel ? 'secondary' : 'primary'}
								aria-pressed={view?.type === 'entry' ? undefined : panel}
								class={view?.type === 'entry' ? 'invisible' : ''}
								aria-hidden={view?.type === 'entry' ? 'true' : undefined}
								tabindex={view?.type === 'entry' ? -1 : undefined}
								onclick={add}
							>
								{viewWords.add}
							</Button>
						{/if}
					{/if}
					{#if wide.current && offerSignIn}
						<a class={linkButton} href={signInPath(HOME)}>{homeWords.signIn}</a>
					{/if}
					{#if wide.current}{@render ask()}{/if}
				</div>
			</div>
			{#if !wide.current && table !== undefined && displays.length > 1}
				<div class="-mx-gutter flex h-11">
					<ViewTabs tabs={displays} current={view?.id} {owned} />
				</div>
			{/if}
			{#if !wide.current}
				<div data-reveal class="flex min-w-0 flex-col items-start gap-1 py-1 not-has-[*]:hidden">
					<SyncStatus />
					{#if view !== undefined}
						<RulesButton {view} onclick={() => openRules('filter')} />
					{/if}
				</div>
			{/if}
		</header>

		<div class="relative flex min-h-0 flex-1 sm:pb-safe">
			<main
				class="isolate min-w-0 flex-1 overflow-auto border-t border-rule-strong bg-raised transition-[margin] motion-slow max-sm:border-b {asking
					? 'xl:mr-ask'
					: panel
						? 'mr-entry'
						: ''} {dropping ? 'ring-2 ring-accent ring-inset' : ''}"
			>
				{@render children()}
			</main>
			{#if panel && table !== undefined && panelView !== undefined}
				<aside
					class="absolute inset-y-0 right-0 w-entry overflow-y-auto border-t border-l border-rule-strong bg-raised"
				>
					{#key panelView.id}
						<Entry tableId={table.id} view={panelView} onclose={() => (panelFor = null)} />
					{/key}
				</aside>
			{/if}
			{#if assistant.available && me.account !== undefined}
				<AskPanel bind:open={asking} {docked} table={table ?? null} view={view ?? null} />
			{/if}
		</div>

		{#if !wide.current}
			<div
				class="flex shrink-0 flex-col pb-safe stays-put {arriving ? 'invisible' : ''}"
				data-testid="dock"
			>
				{#if answering}<AnswerBar onopen={() => (asking = true)} />{/if}
				{#if (adds && !formHidden) || askShown || askHeld || offerSignIn}
					<div class="flex justify-end gap-2 px-gutter py-3">
						{#if offerSignIn}
							<a class="{linkButton} mr-auto" href={signInPath(HOME)}>{homeWords.signIn}</a>
						{/if}
						{#if view?.type === 'entry' && shell.form?.remove}
							<Button variant="secondary" onclick={() => shell.form?.remove?.()}>
								{shell.form.removeLabel ?? common.delete}
							</Button>
						{/if}
						{#if adds && !formHidden}
							<Button
								data-rise
								variant="primary"
								class="min-w-0 flex-1"
								aria-disabled={view?.type === 'entry' && shell.form?.ready === false}
								onclick={add}
							>
								<span class="truncate" aria-live="polite">
									{(view?.type === 'entry' && (shell.form?.hint || shell.form?.label)) ||
										viewWords.add}
								</span>
								{#if view?.type === 'entry' && shell.form?.onward}
									<Icon name="chevron" class="size-4" />
								{/if}
							</Button>
						{/if}
						{@render ask(shell.form?.remove !== undefined)}
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<ImportSheet />
	<SpaceActions space={heldSpace} bind:open={holdingSpace} anchor={spaceAnchor} across />

	{#if table !== undefined}
		<TableMenu bind:open={menuOpen} anchor={menuAnchor} {table} {view} {views} />
		{#if view !== undefined && wide.current}
			<Popover
				bind:open={
					() => rulesSheet !== null,
					(open) => {
						if (!open) rulesSheet = null;
					}
				}
				bind:ref={rulesPanel}
				anchor={menuPlace?.querySelector('button') ?? null}
				side="bottom"
				align="end"
				role="dialog"
				aria-label={RULES[rulesShown]}
				tabindex={-1}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					rulesPanel?.focus();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					menuPlace?.querySelector('button')?.focus();
				}}
				class="z-40 flex max-w-full flex-col gap-3 overflow-y-auto p-3 {rulesShown === 'filter'
					? 'max-h-(--bits-popover-content-available-height) w-100'
					: 'w-xl'}"
			>
				{#if rulesShown === 'colors'}
					<span class="text-sm font-medium text-ink-3">{RULES[rulesShown]}</span>
				{/if}
				<RulesEditor viewId={view.id} kind={rulesShown} />
			</Popover>
		{:else if view !== undefined}
			<Drawer
				open={rulesSheet !== null}
				title={RULES[rulesShown]}
				onclose={() => (rulesSheet = null)}
			>
				<RulesEditor viewId={view.id} kind={rulesShown} />
			</Drawer>
		{/if}
		{#if shell.searching}
			<SearchPanel
				tableId={table.id}
				{view}
				anchor={searchPlace?.querySelector('button') ?? null}
			/>
		{/if}
		<RowSheet bind:open={shell.newRow} tableId={newRowTable ?? table.id} />
		<RowSheet bind:open={resuming} tableId={resumed?.table ?? table.id} rowId={resumed?.row} />
	{/if}
{/if}

<Reconnect />
<KeySheet />
