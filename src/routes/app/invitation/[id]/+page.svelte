<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { ApiError, request } from '#lib/client/api.ts';
	import { answerInvitation } from '#lib/client/invitations.ts';
	import { HOME, tableUrl } from '#lib/client/nav.ts';
	import { reach } from '#lib/client/reach.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { syncNow } from '#lib/client/sync.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import type { Invitation, ShareState } from '#lib/core/shared.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { share as words } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import { invitationText } from '#lib/views/invitation.ts';
	import SignOutButton from '#lib/views/SignOutButton.svelte';

	type Found = { invitation: Invitation; state: ShareState; table: string };

	const id = $derived(page.params.id ?? '');

	let found = $state<Found | null>(null);
	let missing = $state(false);
	let failed = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let busy = $state(false);

	async function open(table: string): Promise<void> {
		await syncNow().catch(() => {});
		await goto(tableUrl(table), { replaceState: true });
	}

	$effect(() => {
		found = null;
		missing = false;
		failed = null;
		if (me.account === null) {
			void goto(signInPath(page.url.pathname), { replaceState: true });
			return;
		}
		if (me.account === undefined && !me.asked) return;
		const of = id;
		return reach(
			() => request<Found>(`/api/invitations/${of}`),
			(answer) => {
				failed = null;
				if (answer.state === 'accepted') void open(answer.table);
				else found = answer;
			},
			(offline, error) => {
				if (error instanceof ApiError && error.status === 404) missing = true;
				else failed = offline ? common.offline : words.failed;
			},
			'share'
		);
	});

	async function say(answer: 'accept' | 'refuse'): Promise<void> {
		if (busy || found === null) return;
		// The session can change under the answer, which empties `found`.
		const { table } = found;
		busy = true;
		problem = (await answerInvitation(id, answer))?.text ?? null;
		busy = false;
		if (problem !== null) return;
		if (answer === 'accept') await open(table);
		else await goto(HOME, { replaceState: true });
	}
</script>

{#if found !== null}
	<div class="overflow-clip wrap-anywhere">
		<Empty text={invitationText(found.invitation)}>
			<Button variant="primary" aria-disabled={busy} onclick={() => void say('accept')}>
				{words.accept}
			</Button>
			<Button aria-disabled={busy} onclick={() => void say('refuse')}>{words.refuse}</Button>
		</Empty>
		{#if problem !== null}
			<p class="px-4" role="alert">{problem}</p>
		{/if}
	</div>
{:else if missing && me.account}
	<div class="wrap-anywhere">
		<Empty text={words.notYours(me.account.email)}>
			<SignOutButton label={words.otherAddress} />
			<Button onclick={() => void goto(HOME)}>{homeWords.backToTables}</Button>
		</Empty>
	</div>
{:else if failed !== null}
	<Empty text={failed}>
		<Button onclick={() => void goto(HOME)}>{homeWords.backToTables}</Button>
	</Empty>
{/if}
