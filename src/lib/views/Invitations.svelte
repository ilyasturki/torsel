<script lang="ts">
	import { tick } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { answerInvitation } from '#lib/client/invitations.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import type { Invitation } from '#lib/core/shared.ts';
	import { share as words } from '#lib/i18n/share.ts';
	import Button from '#lib/ui/Button.svelte';
	import { invitationText } from './invitation.ts';

	const FIRST = 3;

	let all = $state(false);
	let busy = $state<string | null>(null);
	let problem = $state<{ id: string; text: string } | null>(null);
	let list = $state<HTMLElement>();

	const shown = $derived(all ? app.invitations : app.invitations.slice(0, FIRST));
	const more = $derived(app.invitations.length - shown.length);

	async function say(
		event: MouseEvent,
		{ id }: Invitation,
		answer: 'accept' | 'refuse'
	): Promise<void> {
		// The second click of a double-click lands on the next one's line.
		if (busy !== null || event.detail > 1) return;
		busy = id;
		problem = null;
		const at = app.invitations.findIndex((one) => one.id === id);
		const refusal = await answerInvitation(id, answer);
		busy = null;
		if (refusal?.gone) showToast(words.withdrawn);
		else if (refusal !== null) problem = { id, text: refusal.text };
		await tick();
		if (document.activeElement !== document.body) return;
		const left = list?.querySelectorAll<HTMLElement>('[data-answer]') ?? [];
		left[Math.min(at, left.length - 1)]?.focus();
	}
</script>

{#if app.invitations.length > 0}
	<ul bind:this={list} aria-label={words.invitations}>
		{#each shown as invitation (invitation.id)}
			<li
				class="flex gap-x-4 gap-y-3 border-b border-rule px-4 py-3 max-sm:flex-col sm:items-center"
			>
				<span class="min-w-0 flex-1 overflow-clip wrap-anywhere">
					{invitationText(invitation)}
					{#if problem?.id === invitation.id}
						<span class="mt-1 block text-ink-3" role="alert">{problem.text}</span>
					{/if}
				</span>
				<span class="flex shrink-0 gap-2">
					<Button
						class="max-sm:flex-1"
						data-answer
						aria-disabled={busy !== null}
						onclick={(event) => void say(event, invitation, 'accept')}
					>
						{words.accept}
					</Button>
					<Button
						class="max-sm:flex-1"
						aria-disabled={busy !== null}
						onclick={(event) => void say(event, invitation, 'refuse')}
					>
						{words.refuse}
					</Button>
				</span>
			</li>
		{/each}
	</ul>
	{#if more > 0}
		<Button
			variant="ghost"
			class="w-full shrink-0 justify-start rounded-none border-b border-rule px-4"
			onclick={() => (all = true)}
		>
			{words.moreInvitations(more)}
		</Button>
	{/if}
{/if}
