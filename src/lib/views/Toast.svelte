<script lang="ts">
	import { tick, type Snippet } from 'svelte';

	import { goto } from '$app/navigation';

	import { declineMove, followMove, move, toldOnlyHere } from '#lib/client/move.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { sync } from '#lib/client/sync.svelte.ts';
	import {
		dismissToast,
		holdToast,
		notice,
		runToastAction,
		toast
	} from '#lib/client/toast.svelte.ts';
	import { signInPath } from '#lib/core/return-path.ts';
	import { common } from '#lib/i18n/common.ts';
	import { shell as words } from '#lib/i18n/shell.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { toastIn, toastOut } from '#lib/ui/motion.ts';
	import { wide } from '#lib/ui/media.svelte.ts';
	import { focus } from '#lib/ui/styles.ts';
	import { thrown } from '#lib/ui/swipe.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	let {
		raised = false,
		docked = false
	}: {
		/** The assistant's answer has its bar above the bottom one. */
		raised?: boolean;
		/** The assistant lies over the page: the toast takes its own room inside the panel. */
		docked?: boolean;
	} = $props();

	let bar: HTMLElement | undefined = $state();

	/** No room beside the header's buttons: it hangs under the header instead. */
	function hang(node: HTMLElement): () => void {
		const slot = node.parentElement as HTMLElement;
		const observer = new ResizeObserver(() => {
			node.toggleAttribute('data-below', wide.current && node.offsetWidth > slot.clientWidth);
		});
		observer.observe(slot);
		observer.observe(node);
		return () => observer.disconnect();
	}

	function waits(node: HTMLElement): () => void {
		const hold = (): void => holdToast(true);
		const release = (): void => holdToast(false);
		node.addEventListener('pointerenter', hold);
		node.addEventListener('pointerleave', release);
		return () => {
			node.removeEventListener('pointerenter', hold);
			node.removeEventListener('pointerleave', release);
			release();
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
		{@attach thrown(close ?? dismissToast)}
		{@attach close ? undefined : waits}
		class="pointer-events-auto flex min-h-control max-w-full touch-none items-center gap-1 rounded-box bg-fill pl-3 text-on-fill select-none in-data-below:shadow-float max-sm:pl-4 max-sm:shadow-float {action ||
		close
			? ''
			: 'pr-3 max-sm:pr-4'}"
		role="status"
		in:toastIn|global
		out:toastOut|global
	>
		<span class="my-1.5 line-clamp-6 min-w-0 flex-1 wrap-anywhere">{text}</span>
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
		class="shrink-0 self-stretch rounded-box px-3 font-semibold {focus}"
		onclick={followMove}
	>
		{words.movedContinue}
	</button>
{/snippet}

{#snippet show()}
	<button
		type="button"
		class="shrink-0 self-stretch rounded-box px-3 font-semibold {focus}"
		onclick={showDraft}
	>
		{words.movedShow}
	</button>
{/snippet}

{#snippet signIn()}
	<a
		class="flex shrink-0 items-center self-stretch rounded-box px-3 font-semibold {focus}"
		href={signInPath('/app')}
		onclick={() => (move.onlyHere = null)}
	>
		{words.signIn}
	</a>
{/snippet}

{#snippet again()}
	<Tooltip
		side={wide.current ? 'bottom' : 'top'}
		shortcut={toast.action?.kind === 'undo' ? keys('mod', 'z') : keys('mod', 'shift', 'z')}
	>
		{#snippet children(props)}
			<button
				{...props}
				type="button"
				class="shrink-0 self-stretch rounded-box px-3 font-semibold {focus}"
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

<div
	bind:this={bar}
	{@attach docked ? undefined : hang}
	class={docked
		? 'flex shrink-0 flex-col items-center gap-2 px-4 pb-2 empty:hidden'
		: `pointer-events-none relative z-60 flex w-max max-w-[min(30rem,calc(100vw-2rem))] flex-col items-end gap-2 data-below:absolute data-below:top-full data-below:right-gutter data-below:mt-1 max-sm:fixed max-sm:inset-x-4 max-sm:bottom-toast max-sm:w-auto max-sm:max-w-none max-sm:items-center ${raised ? 'max-sm:mb-16' : ''}`}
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
