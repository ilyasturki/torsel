<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { ApiError, request, sentence } from '#lib/client/api.ts';
	import { answerInvitation } from '#lib/client/invitations.ts';
	import { HOME, tableUrl } from '#lib/client/nav.ts';
	import { me } from '#lib/client/session.svelte.ts';
	import { syncNow } from '#lib/client/sync.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import type { Invitation, ShareState } from '#lib/core/shared.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { share as words } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import { invitationText } from '#lib/views/invitation.ts';

	type Found = { invitation: Invitation; state: ShareState; table: string };

	const id = $derived(page.params.id ?? '');

	let found = $state<Found | null>(null);
	let missing = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let busy = $state(false);

	async function open(table: string): Promise<void> {
		await syncNow();
		await goto(tableUrl(table), { replaceState: true });
	}

	async function ask(of: string): Promise<void> {
		missing = null;
		try {
			const answer = await request<Found>(`/api/invitations/${of}`);
			if (of !== id) return;
			if (answer.state === 'accepted') await open(answer.table);
			else found = answer;
		} catch (error) {
			if (of !== id) return;
			missing =
				error instanceof ApiError && error.status === 404 ? sentence(error.message) : words.failed;
		}
	}

	$effect(() => {
		found = null;
		if (me.account === null) {
			void goto(signInPath(page.url.pathname), { replaceState: true });
		} else if (me.account !== undefined || me.asked) void ask(id);
	});

	async function say(answer: 'accept' | 'refuse'): Promise<void> {
		if (busy || found === null) return;
		busy = true;
		problem = await answerInvitation(id, answer);
		busy = false;
		if (problem !== null) return;
		if (answer === 'accept') await open(found.table);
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
{:else if missing !== null}
	<Empty text={missing}>
		<Button onclick={() => void goto(HOME)}>{homeWords.backToTables}</Button>
	</Empty>
{/if}
