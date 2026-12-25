<script lang="ts">
	import { page } from '$app/state';

	import { app } from '#lib/client/app.svelte.ts';
	import { dropRefused, outbox, retryRefused } from '#lib/client/images.svelte.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { asideText, resolveSession, sync, syncNow } from '#lib/client/sync.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { images as imageWords } from '#lib/i18n/images.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import { shell as words } from '#lib/i18n/shell.ts';

	import LeaveDialog from './LeaveDialog.svelte';

	const action = 'underline';
	let erasing = $state(false);

	const offline = $derived(sync.status === 'offline');
	const unsent = $derived(app.pending + outbox.waiting);
	// A device never signed in has nothing to send; a signed-out one still does.
	const signedOut = $derived(
		sync.status === 'signed-out' || (me.account === null && sync.owned && unsent > 0)
	);
	const problem = $derived(
		app.saveFailed ||
			signedOut ||
			(sync.status !== 'idle' ? !offline : outbox.problem !== null || asideText() !== null)
	);
	function retryPhotos(): void {
		retryRefused();
		void syncNow();
	}

	function retryAll(): void {
		void (me.account === undefined ? resolveSession() : syncNow());
	}
</script>

{#if problem}
	<p role="status" class="flex shrink-0 items-center gap-1 font-medium max-sm:flex-wrap">
		{#if app.saveFailed}
			<Rich text={words.saveFailed}>
				{#snippet retry(label: string)}
					<button type="button" class={action} onclick={() => app.retrySave()}>{label}</button>
				{/snippet}
			</Rich>
		{:else if signedOut}
			<Rich
				text={sync.status === 'signed-out' ? words.signedOut(unsent) : words.unsentHere(unsent)}
			>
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
{:else if offline && unsent > 0}
	<p role="status" class="shrink-0 text-ink-3">{words.offline(unsent)}</p>
{/if}

<LeaveDialog
	bind:open={erasing}
	title={words.eraseOtherTitle}
	confirm={settingsWords.eraseForGood}
	erases
	onconfirm={() => void app.reset()}
/>
