<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError, apiBase, request } from '#lib/client/api.ts';
	import { app } from '#lib/client/app.svelte.ts';
	import { reach } from '#lib/client/reach.ts';
	import { sync, syncNow } from '#lib/client/sync.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { formulaTables } from '#lib/core/sql.ts';
	import { common } from '#lib/i18n/common.ts';
	import { publish as words } from '#lib/i18n/publish.ts';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	import { screenName } from './views.ts';

	let { open = $bindable(false), view }: { open?: boolean; view: ViewDef } = $props();

	let token = $state<string | null>(null);
	let loaded = $state(false);
	let busy = $state(false);
	let problem = $state<string | null>(null);
	// The view the open dialog shows: an answer may come once it is closed, or on another view.
	let shown: string | null = null;
	let opening = 0;

	// A sync can hand the same view over as another object.
	const viewId = $derived(view.id);
	const link = $derived(token === null ? '' : `${apiBase() ?? ''}/v/${token}`);

	$effect(() => {
		if (!open) return;
		const id = viewId;
		shown = id;
		opening += 1;
		token = null;
		loaded = false;
		problem = null;
		const stop = reach(
			() => request<{ view: string; token: string }[]>('/api/publications'),
			(listed) => {
				// A list asked before a publish answered must not hide its link.
				token = listed.find((item) => item.view === id)?.token ?? token;
				loaded = true;
				problem = null;
			},
			(offline) => {
				problem = offline ? common.offline : words.failed;
			},
			'publish'
		);
		return () => {
			stop();
			shown = null;
		};
	});

	async function run(id: string, action: () => Promise<void>): Promise<void> {
		busy = true;
		problem = null;
		try {
			await action();
		} catch (error) {
			refusedOffline('publish', error);
			const said =
				error instanceof ApiError && error.status === 404 ? words.notSynced : words.failed;
			if (shown === id) problem = said;
			else showToast(said);
		} finally {
			busy = false;
		}
	}

	const publishView = (of: ViewDef) =>
		run(of.id, async () => {
			const { id } = of;
			const at = opening;
			await syncNow();
			// Closed meanwhile, even if open again: nothing goes public unasked.
			if (shown !== id || opening !== at) return;
			// The server publishes what it holds: a filter, a hidden field or a row it lacks would not apply.
			const read = new Set([
				of.table,
				...app.ws.fields(of.table).flatMap((field) => field.target ?? []),
				...formulaTables(app.ws, of.table)
			]);
			const lacks = app
				.dirtyRecords()
				.some(
					(rec) =>
						rec.id === id || read.has(rec.id) || (read.has(rec.parent) && rec.kind !== 'view')
				);
			if (sync.status !== 'idle' || lacks) {
				problem = words.notSynced;
				return;
			}
			const made = await request<{ token: string }>('/api/publications', {
				method: 'POST',
				body: { view: id }
			});
			if (shown === id) token = made.token;
			else showToast(words.published(screenName(of)));
		});

	const unpublish = (of: ViewDef) =>
		run(of.id, async () => {
			await request(`/api/publications/${of.id}`, { method: 'DELETE' });
			if (shown === of.id) {
				token = null;
				open = false;
			}
			showToast(words.unpublished(screenName(of)));
		});

	async function copy(): Promise<void> {
		await navigator.clipboard.writeText(link);
		showToast(words.linkCopied);
	}
</script>

<Dialog bind:open title={words.publish} readFirst>
	<div class="flex flex-col gap-3">
		<p class="text-ink-3">{words.who}</p>
		{#if token !== null}
			<Input
				class="w-full"
				readonly
				aria-label={words.link}
				value={link}
				onfocus={(event) => event.currentTarget.select()}
			/>
		{/if}
		{#if problem !== null}
			<p class="rounded-box bg-tint p-2" role="alert">{problem}</p>
		{/if}
	</div>

	{#snippet footer()}
		{#if token === null}
			<div class="flex-1"></div>
			<Button variant="primary" disabled={!loaded || busy} onclick={() => void publishView(view)}>
				{words.publishNow}
			</Button>
		{:else}
			<Button variant="ghost" disabled={busy} onclick={() => void unpublish(view)}>
				{words.unpublish}
			</Button>
			<div class="flex-1"></div>
			<Button variant="primary" onclick={copy}>{words.copyLink}</Button>
		{/if}
	{/snippet}
</Dialog>
