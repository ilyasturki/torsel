<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { LOGIN } from '#lib/client/nav.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { signOut } from '#lib/client/sync.svelte.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import Logo from '#lib/ui/Logo.svelte';

	import LeaveDialog from './LeaveDialog.svelte';

	let erasing = $state(false);
	let stuck = $state(false);

	// The web's sign-out needs the server: until it answers, nothing here can change who is signed in.
	const unreached = $derived(!import.meta.env.APP_BUILD && me.account === undefined);

	async function leave(): Promise<void> {
		// Straight to the sign-in screen: signed out, the app draws the store again.
		stuck = !(await signOut(LOGIN));
	}
</script>

<main class="flex min-h-dvh items-center justify-center px-4 pt-safe pb-safe">
	<div class="flex w-full max-w-sm flex-col gap-3 rounded-panel bg-raised p-6 shadow-raised">
		<div class="mb-1"><Logo wordmark class="h-6" /></div>
		{#if unreached}
			<p role="status">{words.otherHere}</p>
			{#if me.asked}
				<p class="text-ink-3">{words.otherOffline}</p>
			{/if}
		{:else}
			<p role="status">
				<Rich text={words.otherAccount}>
					{#snippet erase(label: string)}
						<button type="button" class="underline" onclick={() => (erasing = true)}>
							{label}
						</button>
					{/snippet}
				</Rich>
			</p>
			<p class="text-ink-3">{words.otherUnsent}</p>
			<Button variant="primary" onclick={() => void leave()}>{settingsWords.signOut}</Button>
			{#if stuck}
				<p role="alert">{settingsWords.stillSignedIn}</p>
			{/if}
		{/if}
	</div>
</main>

<LeaveDialog
	bind:open={erasing}
	title={words.eraseOtherTitle}
	confirm={settingsWords.eraseForGood}
	erases
	exports={false}
	onconfirm={() => void app.reset()}
/>
