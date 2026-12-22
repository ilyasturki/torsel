<script lang="ts">
	import { page } from '$app/state';

	import { app } from '#lib/client/app.svelte.ts';
	import { syncedLine } from '#lib/client/format.ts';
	import { dropRefused, outbox, retryRefused } from '#lib/client/images.svelte.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { asideText, resolveSession, sync, syncNow } from '#lib/client/sync.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { images as imageWords } from '#lib/i18n/images.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Popover from '#lib/ui/Popover.svelte';
	import { focus } from '#lib/ui/styles.ts';

	import LeaveDialog from './LeaveDialog.svelte';

	// A narrow header keeps the few words in its row, and a problem's line under it.
	let { part = 'all' }: { part?: 'all' | 'state' | 'problem' } = $props();

	const action = 'underline';
	let erasing = $state(false);

	const offline = $derived(sync.status === 'offline');
	// A device never signed in has nothing to send; a signed-out one still does.
	const unsent = $derived(me.account || offline || sync.owned ? app.pending + outbox.waiting : 0);
	const problem = $derived(
		app.saveFailed ||
			(sync.status !== 'idle' ? !offline : outbox.problem !== null || asideText() !== null)
	);
	const said = $derived(
		unsent === 0 ? words.saved : offline ? words.offline(unsent) : words.toSend(unsent)
	);

	function retryPhotos(): void {
		retryRefused();
		void syncNow();
	}

	function retryAll(): void {
		void (me.account === undefined ? resolveSession() : syncNow());
	}
</script>

{#if problem && part !== 'state'}
	<p
		role="status"
		class="flex shrink-0 items-center gap-1 font-medium max-lg:flex-wrap max-lg:pb-2"
	>
		{#if app.saveFailed}
			<Rich text={words.saveFailed}>
				{#snippet retry(label: string)}
					<button type="button" class={action} onclick={() => app.retrySave()}>{label}</button>
				{/snippet}
			</Rich>
		{:else if sync.status === 'signed-out'}
			<Rich text={words.signedOut(app.pending + outbox.waiting)}>
				{#snippet signin(label: string)}
					<a class={action} href={signInPath(page.url.pathname + page.url.search)}>{label}</a>
				{/snippet}
			</Rich>
		{:else if sync.status === 'error'}
			<Rich text={words.syncFailed}>
				{#snippet retry(label: string)}
					<button type="button" class={action} onclick={retryAll}>{label}</button>
				{/snippet}
			</Rich>
		{:else if sync.status === 'idle' && outbox.problem !== null}
			<span>{outbox.problem}</span>
			<button type="button" class={action} onclick={retryPhotos}>{common.retry}</button>
			<button type="button" class="ml-2 {action}" onclick={() => void dropRefused()}>
				{imageWords.drop}
			</button>
		{:else if sync.status === 'other-account'}
			<Rich text={words.otherAccount}>
				{#snippet erase(label: string)}
					<button type="button" class={action} onclick={() => (erasing = true)}>{label}</button>
				{/snippet}
			</Rich>
		{:else}
			{asideText()}
		{/if}
	</p>
{:else if !problem && me.asked && part !== 'problem'}
	<Popover class="z-50 px-3 py-2 text-sm">
		{#snippet trigger(popover)}
			<button
				{...popover}
				type="button"
				class="h-control shrink-0 rounded-box px-1 text-sm font-medium whitespace-nowrap max-sm:min-w-control max-sm:px-2 {unsent ===
				0
					? 'text-ink-3 hover:text-ink'
					: 'text-ink'} {focus}"
			>
				<Icon name={unsent === 0 ? 'check' : 'arrow-up'} class="size-4 sm:hidden" />
				<span class="max-sm:sr-only" role={offline && unsent > 0 ? 'status' : undefined}>
					{said}
				</span>
			</button>
		{/snippet}
		<p class="sm:hidden">{said}</p>
		<p>{me.account || offline ? syncedLine(sync.at) : words.onlyHere}</p>
	</Popover>
{/if}

<LeaveDialog
	bind:open={erasing}
	title={words.eraseOtherTitle}
	confirm={settingsWords.eraseForGood}
	erases
	onconfirm={() => void app.reset()}
/>
