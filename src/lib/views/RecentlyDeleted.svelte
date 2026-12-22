<script lang="ts">
	import { tick } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import {
		deletedThreads,
		problemOf,
		removeThread,
		restoreThread
	} from '#lib/client/assistant.svelte.ts';
	import { formatDate, formatNumber, formatValue } from '#lib/client/format.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import {
		deletedItems,
		deletedRows,
		restoreDeleted,
		restoreRows,
		type DeletedItem,
		type DeletedRows
	} from '#lib/core/deleted.ts';
	import { KEPT_THREAD_MS, type DeletedThread } from '#lib/core/thread.ts';
	import { todayIso } from '#lib/core/values.ts';
	import { deleted as words } from '#lib/i18n/deleted.ts';
	import Button from '#lib/ui/Button.svelte';

	const { class: extra, nameClass }: { class: string; nameClass: string } = $props();

	const SHOWN = 5;

	type Listed = { id: string; name: string; at: number; details: string; restore: () => unknown };

	let threads = $state<DeletedThread[]>([]);
	let all = $state(false);
	let list = $state<HTMLElement>();

	const day = (ms: number): string => formatDate(todayIso(new Date(ms)));

	function rowsName({ table, rows }: DeletedRows): string {
		const primary = app.ws.primaryField(table);
		const title =
			rows.length > 1 || primary === undefined
				? ''
				: formatValue(primary, app.ws.get(rows[0])?.data[primary.id]);
		return title || words.rows(rows.length, formatNumber(rows.length));
	}

	const items = $derived.by((): Listed[] => {
		void app.version;
		return [
			...deletedItems(app.ws).map((item) => ({
				...item,
				details: words.details(item.kind, item.holds, formatNumber(item.holds), day(item.at)),
				restore: () => restore(item)
			})),
			...deletedRows(app.ws).map((step) => ({
				id: step.rows[0],
				name: rowsName(step),
				at: step.at,
				details: words.byGuest(app.ws.table(step.table)?.name ?? '', step.by, day(step.at)),
				restore: () =>
					applyWithUndo(restoreRows(app.ws, step.rows), words.rowsRestored(step.rows.length))
			})),
			...threads.map((thread) => ({
				id: thread.id,
				name: thread.title,
				at: thread.deletedAt,
				details: words.thread(day(thread.deletedAt + KEPT_THREAD_MS)),
				restore: () => restoreConversation(thread)
			}))
		].toSorted((a, b) => b.at - a.at);
	});

	const shown = $derived(all ? items : items.slice(0, SHOWN));

	async function loadThreads(): Promise<void> {
		// Offline, the tables can still come back.
		threads = await deletedThreads().catch(() => threads);
	}

	$effect(() => {
		if (!me.account) return;
		return reach(
			deletedThreads,
			(found) => (threads = found),
			() => {}
		);
	});

	function restore(item: DeletedItem): void {
		applyWithUndo(restoreDeleted(app.ws, item.id), words.restored(item.name));
	}

	async function restoreConversation(thread: DeletedThread): Promise<void> {
		try {
			await restoreThread(thread.id);
			threads = threads.filter((other) => other.id !== thread.id);
			showToast(words.restored(thread.title), () => {
				removeThread(thread.id).then(loadThreads, (error: unknown) => showToast(problemOf(error)));
			});
		} catch (error) {
			showToast(problemOf(error));
		}
	}

	/** Focus goes on to the item that takes the place of the one restored. */
	async function run(item: Listed, at: number): Promise<void> {
		await item.restore();
		await tick();
		const buttons = list?.querySelectorAll('button') ?? [];
		buttons[Math.min(at, buttons.length - 1)]?.focus();
	}
</script>

{#if items.length > 0}
	<section class={extra}>
		<h2 class={nameClass}>{words.title}</h2>
		<div class="flex max-w-xl min-w-0 flex-1 flex-col gap-2" bind:this={list}>
			{#each shown as item, at (item.id)}
				<div class="flex min-h-row items-center justify-between gap-3">
					<span class="flex min-w-0 flex-col">
						<span class="truncate">{item.name}</span>
						<span class="text-sm text-ink-3">{item.details}</span>
					</span>
					<Button
						variant="ghost"
						aria-label={words.restoreNamed(item.name)}
						onclick={() => void run(item, at)}
					>
						{words.restore}
					</Button>
				</div>
			{/each}
			{#if shown.length < items.length}
				<Button variant="ghost" class="-ml-3 self-start" onclick={() => (all = true)}>
					{words.showAll(formatNumber(items.length))}
				</Button>
			{/if}
		</div>
	</section>
{/if}
