<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';

	import { app } from '#lib/client/app.svelte.ts';
	import { assistant } from '#lib/client/assistant.svelte.ts';
	import { authConfig } from '#lib/client/auth.ts';
	import { removeExamples } from '#lib/client/examples.ts';
	import { HOME, SETTINGS, tableUrl } from '#lib/client/nav.ts';
	import { hold } from '#lib/client/hold.ts';
	import { lastTable } from '#lib/client/place.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { isTyping, shell, startTable } from '#lib/client/shell.svelte.ts';
	import { DRAGGED_TABLE, placeTable, shownSpace } from '#lib/client/space.svelte.ts';
	import { currentDay } from '#lib/client/today.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import { lastEntry, tableFigure } from '#lib/core/figure.ts';
	import { nameTaken } from '#lib/core/names.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { DISCOVER } from '#lib/discover/build.ts';
	import { assistant as said } from '#lib/i18n/assistant.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import { table as tableWords } from '#lib/i18n/table.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Row from '#lib/ui/Row.svelte';
	import { focus, linkButton } from '#lib/ui/styles.ts';
	import HomeFigure from '#lib/views/HomeFigure.svelte';
	import Invitations from '#lib/views/Invitations.svelte';
	import MoveDialog from '#lib/views/MoveDialog.svelte';
	import NameSheet from '#lib/views/NameSheet.svelte';

	// A touch screen has no file to drop on it nor cells to paste.
	const touch = new MediaQuery('pointer: coarse', false);
	const left = lastTable();
	const inApp = import.meta.env.APP_BUILD;

	const today = $derived(currentDay());

	const listed = (base: string) =>
		app.ws.tables(base).map(({ id, name }) => ({
			id,
			name,
			last: lastEntry(app.ws, id),
			figure: tableFigure(app.ws, id, {
				chart: (config) => app.chart(id, config),
				kept: (config) => app.kept(id, config),
				computed: () => app.computed(id),
				today
			})
		}));

	const space = $derived(shownSpace());

	const own = $derived.by(() => {
		void app.version;
		return space === undefined ? [] : listed(space);
	});

	const shared = $derived.by(() => {
		void app.version;
		// Not `Map.groupBy`: it is missing before Safari 17.4, and nothing polyfills it.
		const owners = new Map<string, string[]>();
		for (const { id, name } of app.ws.sharedBases()) {
			owners.set(name, [...(owners.get(name) ?? []), id]);
		}
		return [...owners]
			.map(([owner, ids]) => ({
				id: ids[0],
				name: shareWords.sharedBy(owner),
				tables: ids.flatMap(listed)
			}))
			.filter((group) => group.tables.length > 0);
	});

	const empty = $derived.by(() => {
		void app.version;
		const spaces = app.ws.bases();
		return spaces.length <= 1 && own.length === 0 && shared.length === 0;
	});
	// Its place is held until the session answers, so nothing beside it moves.
	const signingIn = $derived(me.account === null || (me.account === undefined && !me.asked));

	let signUp = $state(false);

	$effect(() => {
		if (!empty || me.account !== null) return;
		return reach(
			authConfig,
			(config) => (signUp = config.signUp),
			() => (signUp = false)
		);
	});

	let held = $state<string | null>(null);
	let renaming = $state<string | null>(null);
	let holding = $state(false);
	let moving = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	let over = $state<string | null>(null);

	const actions = $derived.by((): Action[] => {
		const at = own.findIndex((table) => table.id === held);
		if (at < 0) return [];
		const id = own[at].id;
		const shift = (by: number, label: string, icon: Action['icon']): Action => ({
			label,
			icon,
			disabled: own[at + by] === undefined,
			act: () => placeTable(id, { by })
		});
		return [
			shift(-1, words.moveUp, 'arrow-up'),
			shift(1, words.moveDown, 'arrow-down'),
			{ label: words.moveTo, icon: 'open', act: () => (moving = true) },
			{ label: tableWords.renameTable, icon: 'pencil', act: () => (renaming = id) }
		];
	});

	function rename(name: string): void {
		const before = renaming === null ? undefined : app.ws.table(renaming);
		if (before === undefined) return;
		const holder = nameTaken(app.ws.tables(before.space), name, before.id);
		if (holder !== undefined) {
			showToast(tableWords.nameTaken(holder.name));
			return;
		}
		applyWithUndo(updateRecord(app.ws, before.id, { name }), said.renameTable(before.name, name));
	}

	function focusAtDesk(node: HTMLElement): void {
		// On touch, focus would raise the keyboard, or ring a row nobody pointed at.
		if (
			node.dataset.table === left &&
			!isTyping(document.activeElement) &&
			matchMedia('(pointer: fine)').matches
		) {
			node.focus();
		}
	}

	const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

	function step(event: KeyboardEvent): void {
		const by = STEPS[event.key];
		if (by === undefined) return;
		const rows = [...document.querySelectorAll<HTMLElement>('[data-home-row]')];
		const next = rows[rows.indexOf(event.currentTarget as HTMLElement) + by];
		if (next !== undefined) {
			event.preventDefault();
			next.focus();
		}
	}

	const dragged = (event: DragEvent): boolean =>
		event.dataTransfer?.types.includes(DRAGGED_TABLE) === true;
</script>

{#snippet lines(tables: ReturnType<typeof listed>, mine: boolean)}
	{#each tables as table (table.id)}
		<li
			class="border-b border-rule {over === table.id ? 'bg-tint-2' : ''}"
			ondragover={(event) => {
				if (!mine || !dragged(event)) return;
				event.preventDefault();
				over = table.id;
			}}
			ondragleave={() => (over = null)}
			ondrop={(event) => {
				over = null;
				if (!mine || !dragged(event)) return;
				event.preventDefault();
				placeTable(event.dataTransfer?.getData(DRAGGED_TABLE) ?? '', { at: table.id });
			}}
		>
			<Row
				href={tableUrl(table.id)}
				chosen={table.id === left}
				aria-current="true"
				data-home-row
				data-table={table.id}
				draggable={mine && wide.current && !touch.current}
				style="-webkit-touch-callout: none"
				onkeydown={step}
				ondragstart={(event) => event.dataTransfer?.setData(DRAGGED_TABLE, table.id)}
				{@attach focusAtDesk}
				{@attach mine
					? hold((node) => {
							held = table.id;
							anchor = node;
							holding = true;
						})
					: undefined}
			>
				{table.name}
				{#snippet end()}
					<HomeFigure figure={table.figure} last={table.last} {today} />
				{/snippet}
			</Row>
		</li>
	{/each}
{/snippet}

<div class="flex flex-col {empty ? 'min-h-full' : ''}">
	{#if me.account !== null}<Invitations />{/if}
	{#if empty}
		<Empty text={inApp || touch.current ? words.noTablesApp : words.noTables}>
			{#if signingIn}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a
					href={signInPath(HOME)}
					class="inline-flex h-control items-center rounded-box bg-accent px-3 font-medium text-on-accent hover:opacity-90 {focus} {me.account ===
					null
						? ''
						: 'invisible'}"
				>
					{words.signIn}
				</a>
			{/if}
			<Button variant={signingIn ? 'secondary' : 'primary'} onclick={() => startTable(space)}>
				{words.newTable}
			</Button>
			<Button onclick={() => (shell.importing = { into: null })}>{words.importFile}</Button>
			<a href={SETTINGS} class={linkButton}>{shellWords.settings}</a>
			{#if signUp && me.account === null}
				<p class="w-full text-ink-3">
					{assistant.available ? words.accountAsks : words.accountFinds}
				</p>
			{/if}
		</Empty>
	{:else}
		<ul aria-label={shellWords.tables}>
			{@render lines(own, true)}
		</ul>
		<div class="border-b border-rule text-ink-3">
			<Row icon="plus" onclick={() => startTable(space)}>{words.newTable}</Row>
		</div>
		{#if space === DISCOVER}
			<div class="border-b border-rule text-ink-3">
				<Row onclick={removeExamples}><span class="pl-7">{words.removeExamples}</span></Row>
			</div>
		{/if}
		{#each shared as group (group.id)}
			<h2
				class="truncate border-b border-rule px-4 pt-6 pb-2 text-sm text-ink-3"
				id="home-{group.id}"
			>
				{group.name}
			</h2>
			<ul aria-labelledby="home-{group.id}">
				{@render lines(group.tables, false)}
			</ul>
		{/each}
		<div class="border-b border-rule text-ink-3">
			<Row href={SETTINGS}><span class="pl-7">{shellWords.settings}</span></Row>
		</div>
	{/if}
</div>

<Actions
	bind:open={holding}
	{anchor}
	title={own.find((table) => table.id === held)?.name ?? ''}
	{actions}
/>
<MoveDialog table={held} bind:open={moving} />
<NameSheet
	open={renaming !== null}
	onclose={() => (renaming = null)}
	title={tableWords.renameTable}
	initial={renaming === null ? '' : (app.ws.table(renaming)?.name ?? '')}
	action={common.rename}
	onsave={rename}
/>
