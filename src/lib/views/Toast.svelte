<script lang="ts">
	import { tick, type Snippet } from 'svelte';

	import { goto } from '$app/navigation';

	import { declineMove, followMove, move, toldOnlyHere } from '#lib/client/move.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { sync } from '#lib/client/sync.svelte.ts';
	import { notice, runToastAction, toast } from '#lib/client/toast.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { pop } from '#lib/ui/motion.ts';
	import { roomy } from '#lib/ui/media.svelte.ts';
	import { focus } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	let {
		raised = false,
		aside = false,
		docked = false
	}: {
		/** The assistant's answer has its bar above the bottom one. */
		raised?: boolean;
		/** The assistant is open at the right. */
		aside?: boolean;
		/** It lies over the page: the toast takes its own room inside the panel. */
		docked?: boolean;
	} = $props();

	// What one taps next in a form runs down the page to the bottom bar.
	const high = $derived(shell.form !== null && !roomy.current);

	let bar: HTMLElement | undefined = $state();

	// A photo field holds no box: its label and its Add tile stand for it.
	const FIELDS =
		'label[for], [data-add], input:not([type="checkbox"], [type="file"], [type="hidden"]), textarea, [aria-haspopup="listbox"], [role="slider"]';

	/** Whether the toast lies over the field in use, or over any field of an open sheet. */
	function covers(pill: Element): boolean {
		const box = pill.getBoundingClientRect();
		const sheet = [...document.querySelectorAll('[role="dialog"]:not([data-state="closed"])')].at(
			-1
		);
		const focused = document.activeElement;
		// A closing sheet still holds the focus.
		const filling = sheet
			? [...sheet.querySelectorAll(FIELDS)]
			: focused?.matches(FIELDS) && focused.closest('[role="dialog"]') === null
				? [focused]
				: [];
		return filling.some((field) => {
			const rect = field.getBoundingClientRect();
			return (
				rect.top < box.bottom &&
				rect.bottom > box.top &&
				rect.left < box.right &&
				rect.right > box.left
			);
		});
	}

	/** Goes to the top of the screen rather than lie over a field, and stays there. */
	function dodge(node: HTMLElement): () => void {
		const place = (): void => {
			if ([...node.children].some(covers)) {
				node.classList.replace('bottom-toast', 'top-toast-high');
			}
		};
		const frame = requestAnimationFrame(place);
		addEventListener('focusin', place);
		addEventListener('resize', place);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener('focusin', place);
			removeEventListener('resize', place);
		};
	}

	async function showDraft(): Promise<void> {
		const table = move.draft?.split('.')[1];
		if (table === undefined) return;
		await goto(tableUrl(table));
		shell.reopen += 1;
	}

	/** Undo from the keyboard leaves focus on the Redo that replaces it. */
	async function act(event: MouseEvent): Promise<void> {
		const keyboard = (event.currentTarget as HTMLElement).matches(':focus-visible');
		runToastAction();
		if (!keyboard) return;
		await tick();
		bar?.querySelector<HTMLElement>('button')?.focus();
	}
</script>

{#snippet pill(
	text: string,
	action: Snippet | null,
	close: (() => void) | null = null,
	shown?: () => void
)}
	<div
		{@attach shown}
		class="pointer-events-auto flex min-h-control max-w-full items-center gap-3 rounded-panel bg-fill pl-3 text-on-fill shadow-float {action ||
		close
			? 'pr-1'
			: 'pr-3'}"
		role="status"
	>
		<span class="my-2 line-clamp-6 flex-1 wrap-anywhere">{text}</span>
		{@render action?.()}
		{#if close}
			<button
				type="button"
				class="inline-flex size-control shrink-0 items-center justify-center rounded-box {focus}"
				aria-label={common.close}
				onclick={close}
			>
				<Icon name="x" />
			</button>
		{/if}
	</div>
{/snippet}

{#snippet carryOn()}
	<button
		type="button"
		class="shrink-0 self-stretch rounded-box px-2 font-semibold {focus}"
		onclick={followMove}
	>
		{words.movedContinue}
	</button>
{/snippet}

{#snippet show()}
	<button
		type="button"
		class="shrink-0 self-stretch rounded-box px-2 font-semibold {focus}"
		onclick={showDraft}
	>
		{words.movedShow}
	</button>
{/snippet}

{#snippet signIn()}
	<a
		class="flex shrink-0 items-center self-stretch rounded-box px-2 font-semibold {focus}"
		href={signInPath('/app')}
		onclick={() => (move.onlyHere = null)}
	>
		{words.signIn}
	</a>
{/snippet}

{#snippet again()}
	<Tooltip
		side="top"
		shortcut={toast.action?.kind === 'undo' ? keys('mod', 'z') : keys('mod', 'shift', 'z')}
	>
		{#snippet children(props)}
			<button
				{...props}
				type="button"
				class="shrink-0 self-stretch rounded-box px-2 font-semibold {focus}"
				onclick={act}
				onkeydown={(event) => {
					if (event.key === 'Enter' && event.repeat) event.preventDefault();
				}}
			>
				{toast.action?.kind === 'redo' ? common.redo : common.undo}
			</button>
		{/snippet}
	</Tooltip>
{/snippet}

{#if notice.text || toast.text || move.offered || move.onlyHere}
	{#key `${toast.seq} ${notice.text}`}
		<div
			bind:this={bar}
			class="pointer-events-none flex flex-col gap-2 {docked
				? 'shrink-0 px-4 pb-2'
				: `absolute inset-x-gutter ${high ? 'top-toast-high' : 'bottom-toast'} z-60 items-center sm:left-auto sm:w-90 sm:max-w-full sm:items-stretch ${raised ? 'mb-16' : ''} ${aside ? 'xl:mr-ask-clear' : ''}`}"
			transition:pop|global
			{@attach docked ? undefined : dodge}
		>
			{#if move.offered && sync.movedTo !== null}
				{@const offer = words.moved(new URL(sync.movedTo).host)}
				{@render pill(
					move.left === null ? offer : `${offer}. ${move.left}`,
					move.left !== null && move.draft !== null ? show : carryOn,
					declineMove
				)}
			{/if}
			{#if move.onlyHere}
				{@render pill(move.onlyHere, signIn, () => (move.onlyHere = null), toldOnlyHere)}
			{/if}
			{#if notice.text}
				{@render pill(notice.text, null, () => (notice.text = ''))}
			{/if}
			{#if toast.text}
				{@render pill(toast.text, toast.action === null ? null : again)}
			{/if}
		</div>
	{/key}
{/if}
