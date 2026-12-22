<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';

	import { app } from '#lib/client/app.svelte.ts';
	import { formatDate } from '#lib/client/format.ts';
	import { HOME, tableUrl } from '#lib/client/nav.ts';
	import { lastTable } from '#lib/client/place.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { isTyping, logTo, shell, startTable } from '#lib/client/shell.svelte.ts';
	import { currentDay } from '#lib/client/today.svelte.ts';
	import { lastLogged, tableFigure } from '#lib/core/figure.ts';
	import { isSharedBase } from '#lib/core/shared.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { focus } from '#lib/ui/styles.ts';
	import HomeFigure from '#lib/views/HomeFigure.svelte';
	import HomeTrend from '#lib/views/HomeTrend.svelte';
	import Invitations from '#lib/views/Invitations.svelte';

	// A touch screen has no file to drop on it nor cells to paste.
	const touch = new MediaQuery('pointer: coarse', false);
	const left = lastTable();
	const inApp = import.meta.env.APP_BUILD;

	const today = $derived(currentDay());

	const listed = (base: string) =>
		lastLogged(app.ws, base).map((table) => ({
			...table,
			adds: app.canAddRows(table.id),
			figure: tableFigure(app.ws, table.id, {
				chart: (config) => app.chart(table.id, config),
				kept: (config) => app.kept(table.id, config),
				computed: () => app.computed(table.id),
				today
			})
		}));

	const groups = $derived.by(() => {
		void app.version;
		// Not `Map.groupBy`: it is missing before Safari 17.4, and nothing polyfills it.
		const owners = new Map<string, string[]>();
		for (const { id, name } of app.ws.sharedBases()) {
			owners.set(name, [...(owners.get(name) ?? []), id]);
		}
		return [
			...app.ws.bases().map(({ id, name }) => ({ id, name, tables: listed(id) })),
			...[...owners].map(([owner, ids]) => ({
				id: ids[0],
				name: shareWords.sharedBy(owner),
				tables: ids.flatMap(listed)
			}))
		];
	});

	const filled = $derived(groups.filter((group) => group.tables.length > 0));
	const grouped = $derived(groups.length > 1 || filled.some((group) => isSharedBase(group.id)));
	const signingIn = $derived(inApp && me.account === null);

	function focusAtDesk(node: HTMLElement, when = true): void {
		// On touch, focus would raise the keyboard, or ring a row nobody pointed at.
		if (when && !isTyping(document.activeElement) && matchMedia('(pointer: fine)').matches) {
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

	// A new table's line pushes the others along: the second click of a double-click on New table lands here.
	const twice = (event: MouseEvent): boolean => event.detail > 1;
</script>

<div class="@container flex min-h-full flex-col">
	{#if me.account !== null}<Invitations />{/if}
	{#if filled.length === 0}
		<Empty text={inApp || touch.current ? words.noTablesApp : words.noTables}>
			{#if signingIn}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a
					href={signInPath(HOME)}
					class="inline-flex h-control items-center rounded-box bg-accent px-3 font-medium text-on-accent hover:opacity-90 {focus}"
				>
					{words.signIn}
				</a>
			{/if}
			<Button variant={signingIn ? 'secondary' : 'primary'} onclick={() => startTable()}>
				{words.newTable}
			</Button>
			<Button onclick={() => (shell.importing = { into: null })}>{words.importFile}</Button>
		</Empty>
	{:else}
		<div
			class="hidden h-8 shrink-0 border-b border-rule-strong bg-band text-sm font-medium text-ink-3 @4xl:flex"
			aria-hidden="true"
		>
			<div class="grid min-w-0 flex-1 grid-cols-home-wide">
				{#each [words.table, words.lastEntry, words.lastFigure, words.trend] as heading (heading)}
					<span class="flex items-center border-r border-rule-col px-4">{heading}</span>
				{/each}
			</div>
			<span class="w-16 shrink-0"></span>
		</div>
		{#each filled as base (base.id)}
			{#if grouped}
				<h2
					class="truncate border-b border-rule-strong bg-band px-4 py-1.5 text-sm font-medium text-ink-3"
					id="home-{base.id}"
				>
					{base.name}
				</h2>
			{/if}
			<ul aria-labelledby={grouped ? `home-${base.id}` : undefined}>
				{#each base.tables as table (table.id)}
					{@const here = table.id === left}
					<li class="flex min-h-home-row items-stretch border-b border-rule">
						<a
							href={tableUrl(table.id)}
							use:focusAtDesk={here}
							onkeydown={step}
							onclick={(event) => {
								if (twice(event)) event.preventDefault();
							}}
							data-home-row
							aria-current={here ? 'true' : undefined}
							class="grid min-w-0 flex-1 grid-cols-home items-center gap-x-3 pl-4 transition-colors motion @4xl:grid-cols-home-wide @4xl:items-stretch @4xl:gap-0 @4xl:pl-0 {focus} {here
								? 'bg-selected mark-selected'
								: 'hover:bg-tint'}"
						>
							<span class="flex min-w-0 flex-col py-2 @4xl:contents">
								<span
									class="truncate font-medium @4xl:flex @4xl:items-center @4xl:border-r @4xl:border-rule-col @4xl:px-4"
								>
									<span class="truncate">{table.name}</span>
								</span>
								<span
									class="text-sm text-ink-3 @4xl:flex @4xl:items-center @4xl:border-r @4xl:border-rule-col @4xl:px-4 @4xl:text-base @4xl:text-ink"
								>
									{#if table.last !== null}
										{table.last === today ? words.today : formatDate(table.last)}
									{/if}
								</span>
							</span>
							<span
								class="flex min-w-0 flex-col justify-center py-2 @4xl:border-r @4xl:border-rule-col @4xl:px-4"
							>
								{#if table.figure !== null}<HomeFigure figure={table.figure} />{/if}
							</span>
							<span
								class="hidden min-w-0 flex-col justify-center overflow-hidden border-r border-rule-col px-4 @4xl:flex"
							>
								{#if table.figure !== null}<HomeTrend figure={table.figure} {today} />{/if}
							</span>
						</a>
						<span class="flex w-16 shrink-0 items-center justify-center max-sm:w-15 max-sm:pr-1">
							{#if table.adds}
								<Button
									class="w-control max-sm:px-0 sm:px-0"
									aria-label={words.logTo(table.name)}
									onclick={(event) => {
										if (!twice(event)) logTo(table.id);
									}}
								>
									<Icon name="plus" class="size-4" />
								</Button>
							{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/each}
	{/if}
</div>
