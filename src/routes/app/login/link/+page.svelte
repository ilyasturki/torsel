<script lang="ts">
	import { onMount } from 'svelte';

	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';

	import { ApiError } from '#lib/client/api.ts';
	import { verifyLink } from '#lib/client/auth.ts';
	import { HOME, SETTINGS } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { adoptSession, resolveSession } from '#lib/client/sync.svelte.ts';
	import { returnTarget, signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { login as words } from '#lib/i18n/login.ts';
	import { settings as settingsWords } from '#lib/i18n/settings.ts';
	import Button from '#lib/ui/Button.svelte';
	import Logo from '#lib/ui/Logo.svelte';
	import SignOutButton from '#lib/views/SignOutButton.svelte';

	const to = page.url.searchParams.get('to');

	let outcome = $state<'checking' | 'offline' | 'dropped' | 'expired' | 'held'>('checking');
	/** The account already open here, which the link leaves alone. */
	let open = $state('');
	let stuck = $state(false);
	let stop: (() => void) | undefined;

	async function signedIn(droppedPassword: boolean): Promise<void> {
		try {
			// Adopting reloads a browser that held another account, and the spent link would read as expired.
			await replaceState(returnTarget(to), {});
			await adoptSession();
			if (droppedPassword) {
				outcome = 'dropped';
			} else {
				await goto(returnTarget(to), { replaceState: true });
			}
		} catch {
			outcome = 'expired';
		}
	}

	async function held(email: string): Promise<void> {
		// Signing out counts what is unsent, which needs the device's store read.
		await resolveSession();
		open = email;
		outcome = 'held';
	}

	function verify(): void {
		const token = page.url.searchParams.get('token');
		if (token === null) {
			outcome = 'expired';
			return;
		}

		outcome = 'checking';
		stop?.();
		stop = reach(
			() => verifyLink(token),
			({ droppedPassword }) => void signedIn(droppedPassword),
			(offline, error) => {
				if (error instanceof ApiError && error.status === 409) {
					void held((error.payload as { email: string }).email);
				} else {
					outcome = offline ? 'offline' : 'expired';
				}
			}
		);
	}

	function left(done: boolean): void {
		stuck = !done;
		if (done) verify();
	}

	onMount(() => {
		verify();
		return () => stop?.();
	});
</script>

<svelte:head>
	<title>{words.title}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="flex min-h-dvh items-center justify-center px-4 pt-safe pb-safe">
	<div class="flex w-full max-w-sm flex-col gap-3 rounded-panel bg-raised p-6 shadow-raised">
		<div class="mb-1"><Logo wordmark class="h-6" /></div>
		{#if outcome === 'checking'}
			<p role="status" class="text-ink-3">{words.signingIn}</p>
		{:else if outcome === 'offline'}
			<p role="status">{common.offline}</p>
		{:else if outcome === 'dropped'}
			<p role="status">{words.signedIn}</p>
			<p class="text-ink-3">{words.passwordDropped}</p>
			<a class="font-medium underline" href={SETTINGS}>{words.openSettings}</a>
		{:else if outcome === 'held'}
			<p role="status" class="break-words">{words.openHere(open)}</p>
			{#if stuck}<p role="alert">{settingsWords.stillSignedIn}</p>{/if}
			<div class="flex flex-col gap-2 sm:flex-row *:sm:flex-1">
				<Button variant="primary" onclick={() => void goto(HOME, { replaceState: true })}>
					{words.stay}
				</Button>
				<SignOutButton onleft={left} />
			</div>
		{:else}
			<p role="alert">{words.linkExpired}</p>
			<a class="font-medium underline" href={signInPath(to)}>{words.backToSignIn}</a>
		{/if}
	</div>
</main>
