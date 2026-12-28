<script lang="ts">
	import { tick, untrack } from 'svelte';

	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { ApiError, apiBase } from '#lib/client/api.ts';
	import type { AuthConfig } from '#lib/client/auth.ts';
	import { authConfig, requestSignInMail, verifyCode } from '#lib/client/auth.ts';
	import { INVITATION } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { adoptSession } from '#lib/client/sync.svelte.ts';
	import { returnPath, returnTarget } from '#lib/core/return-path.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { login as words } from '#lib/i18n/login.ts';
	import { locale } from '#lib/i18n/runtime.ts';
	import { share as shareWords } from '#lib/i18n/share.ts';
	import { localePath } from '#lib/site/site.ts';
	import Button from '#lib/ui/Button.svelte';
	import CodeInput from '#lib/ui/CodeInput.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { linkButton } from '#lib/ui/styles.ts';
	import ServerForm from '#lib/views/ServerForm.svelte';

	let {
		open,
		to: rawTo,
		refused = null,
		onclose
	}: {
		open: boolean;
		to: string | null;
		/** Why Google sent the visitor back here. */
		refused?: string | null;
		onclose: () => void;
	} = $props();

	const inApp = import.meta.env.APP_BUILD;
	const OAUTH_REFUSALS = new Map([
		['google', words.googleFailed],
		['google-closed', words.googleClosed]
	]);

	const to = $derived(returnPath(rawTo));
	const target = $derived(returnTarget(rawTo));
	const googleHref = $derived(
		`/api/auth/google${to === null ? '' : `?to=${encodeURIComponent(to)}`}`
	);

	let base = $state(apiBase());
	let step = $state<'server' | 'email' | 'code'>('email');
	let config = $state<AuthConfig | null>(null);
	let email = $state('');
	let code = $state('');
	let problem = $state('');
	let busy = $state(false);
	let sentAgain = $state(false);
	let fields: HTMLElement | undefined = $state();

	$effect.pre(() => {
		if (!open) return;
		untrack(() => {
			base = apiBase();
			step = base === null ? 'server' : 'email';
			code = '';
			sentAgain = false;
			problem = OAUTH_REFUSALS.get(refused ?? '') ?? '';
		});
	});

	$effect(() => {
		if (!open || base === null) return;
		return reach(
			authConfig,
			(answer) => (config = answer),
			() => (config = null)
		);
	});

	async function attempt(action: () => Promise<void>): Promise<void> {
		if (busy) return;
		problem = '';
		busy = true;
		try {
			await action();
		} catch (error) {
			if (!(error instanceof ApiError)) problem = words.offline;
			else problem = error.status === 401 ? words.wrongCode : error.message;
		} finally {
			busy = false;
		}
	}

	function send(): Promise<void> {
		return attempt(async () => {
			await requestSignInMail(email, to);
			sentAgain = step === 'code';
			step = 'code';
		});
	}

	function submitCode(): Promise<void> {
		return attempt(async () => {
			try {
				await verifyCode(email, code);
			} catch (error) {
				code = '';
				throw error;
			}
			await adoptSession();
			if (target !== page.url.pathname + page.url.search) {
				await goto(target, { replaceState: true });
			}
			onclose();
		});
	}

	function back(): void {
		problem = '';
		code = '';
		sentAgain = false;
		void move('email');
	}

	// The control that was pressed goes with its step, which would leave focus on the close button.
	async function move(next: 'server' | 'email'): Promise<void> {
		step = next;
		await tick();
		fields?.querySelector('input')?.focus();
	}

	function legalHref(path: string): string {
		const page = localePath(locale(), path);
		return inApp ? `${base}${page}` : page;
	}

	const title = $derived(
		step === 'server' ? words.connectServer : step === 'code' ? words.yourCode : words.signInOrUp
	);
</script>

{#snippet alert()}
	<p role="alert" class="min-h-lh text-sm text-wrong">{problem}</p>
{/snippet}

<Dialog
	bind:open={() => open, (next) => !next && onclose()}
	{title}
	typeOnOpen={false}
	onback={step === 'code' || (step === 'server' && base !== null) ? back : undefined}
>
	{#if step === 'server'}
		<div class="flex flex-col gap-3" bind:this={fields}>
			<p class="text-ink-3">{words.serverIntro}</p>
			<ServerForm
				onconnected={(address) => {
					base = address;
					void move('email');
				}}
			/>
		</div>
	{:else if step === 'code'}
		<div class="flex flex-col gap-3">
			<p role="status" class="break-words text-ink-3">{words.sentTo(email)}</p>
			<CodeInput bind:value={code} disabled={busy} oncomplete={() => void submitCode()} />
			{@render alert()}
			<p class="text-sm text-ink-3">
				{config?.emailDelivers === false
					? words.noEmailService
					: sentAgain
						? words.sentAgain
						: words.nothingCame}
			</p>
			<Button disabled={busy} onclick={() => void send()}>{words.sendAgain}</Button>
		</div>
	{:else}
		<div class="flex flex-col gap-3" bind:this={fields}>
			{#if target.startsWith(INVITATION)}<p class="text-ink-3">{shareWords.signInFor}</p>{/if}
			{#if !inApp && config?.google}
				<a class="{linkButton} gap-2" href={googleHref} data-sveltekit-reload>
					<svg class="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
						<path
							d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
						/>
					</svg>
					{words.google}
				</a>
			{/if}
			<form
				class="flex flex-col gap-3"
				onsubmit={(event) => {
					event.preventDefault();
					void send();
				}}
			>
				<Field label={words.email}>
					<Input
						type="email"
						name="email"
						autocomplete="email"
						autocapitalize="off"
						spellcheck="false"
						placeholder={words.emailExample}
						bind:value={email}
						required
					/>
				</Field>
				{#if config?.signUp === false}
					<p class="text-sm text-ink-3">{words.noNewAccounts}</p>
				{/if}
				{#if inApp}
					<p class="flex items-center gap-1 text-sm text-ink-3">
						<span class="min-w-0 truncate">{words.server(base ?? '')}</span>
						<button type="button" class="underline" onclick={() => void move('server')}>
							{words.change}
						</button>
					</p>
				{/if}
				<Button type="submit" variant="primary" disabled={busy}>{words.emailCode}</Button>
			</form>
			{@render alert()}
			<p class="text-sm text-ink-3">
				<Rich text={words.consent}>
					{#snippet terms(label: string)}
						<a class="underline" href={legalHref('/terms')}>{label}</a>
					{/snippet}
					{#snippet privacy(label: string)}
						<a class="underline" href={legalHref('/privacy')}>{label}</a>
					{/snippet}
				</Rich>
			</p>
		</div>
	{/if}
</Dialog>
