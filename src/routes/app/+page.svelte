<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { assistant } from '#lib/client/assistant.svelte.ts';
	import { authConfig } from '#lib/client/auth.ts';
	import { removeExamples } from '#lib/client/examples.ts';
	import { HOME, tableUrl } from '#lib/client/nav.ts';
	import { hold } from '#lib/client/hold.ts';
	import { lastTable } from '#lib/client/place.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { isTyping, shell, startTable } from '#lib/client/shell.svelte.ts';
	import {
		DRAGGED_TABLE,
		moveToSpace,
		NEW_SPACE,
		placeTable,
		shownSpace,
		typing
	} from '#lib/client/space.svelte.ts';
	import { currentDay } from '#lib/client/today.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { DISCOVER } from '#lib/discover/ids.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { touch, wide } from '#lib/ui/media.svelte.ts';
	import Row from '#lib/ui/Row.svelte';
	import { focus } from '#lib/ui/styles.ts';
	import HomeLine from '#lib/views/HomeLine.svelte';
	import Invitations from '#lib/views/Invitations.svelte';

	const left = lastTable();
	const inApp = import.meta.env.APP_BUILD;

	const today = $derived(currentDay());

	// A space being named holds no table yet.
	const space = $derived(typing.space === NEW_SPACE ? undefined : shownSpace());

	const own = $derived.by(() => {
		void app.version;
		return space === undefined ? [] : app.ws.tables(space);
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
				tables: ids.flatMap((base) => app.ws.tables(base))
			}))
			.filter((group) => group.tables.length > 0);
	});

	const empty = $derived.by(() => {
		void app.version;
		const spaces = app.ws.bases();
		const first = spaces.length <= 1 && typing.space !== NEW_SPACE;
		return first && own.length === 0 && shared.length === 0;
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
	let holding = $state(false);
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
			...app.ws
				.bases()
				.filter((other) => other.id !== space)
				.map((other): Action => ({
					label: words.moveToSpace(other.name),
					icon: 'open',
					act: () => moveToSpace(id, other.id)
				}))
		];
	});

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

{#snippet lines(tables: typeof own, mine: boolean)}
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
				<HomeLine id={table.id} name={table.name} {today} />
			</Row>
		</li>
	{/each}
{/snippet}

<div class="flex flex-col {empty ? 'min-h-full' : ''}">
	{#if me.account !== null}<Invitations />{/if}
	{#if own.length === 0}
		<Empty text={empty && !inApp && !touch.current ? words.noTables : words.noTablesApp}>
			{#if empty && signingIn}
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
			<Button
				variant={empty && signingIn ? 'secondary' : 'primary'}
				onclick={() => startTable(space)}
			>
				{words.newTable}
			</Button>
			<Button onclick={() => (shell.importing = { into: null })}>{words.importFile}</Button>
			{#if empty && signUp && me.account === null}
				<p class="w-full text-ink-3">
					{assistant.available ? words.accountAsks : words.accountFinds}
				</p>
			{/if}
		</Empty>
	{:else}
		<div
			class="sticky top-0 z-10 grid grid-cols-home gap-4 border-b border-rule bg-raised py-2 pr-11 pl-4 text-sm text-ink-3 max-sm:hidden"
			aria-hidden="true"
		>
			<span>{words.table}</span>
			<span>{words.standing}</span>
			<span>{words.lastRow}</span>
		</div>
		<ul aria-label={shellWords.tables}>
			{@render lines(own, true)}
		</ul>
		{#if space === DISCOVER}
			<div class="border-b border-rule text-ink-3">
				<Row onclick={removeExamples}>{words.removeExamples}</Row>
			</div>
		{/if}
		<div class="flex flex-wrap gap-2 px-4 py-3">
			<Button onclick={() => startTable(space)}><Icon name="plus" />{words.newTable}</Button>
			<Button onclick={() => (shell.importing = { into: null })}>{words.importFile}</Button>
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
</div>

<Actions
	bind:open={holding}
	{anchor}
	title={own.find((table) => table.id === held)?.name ?? ''}
	{actions}
/>
