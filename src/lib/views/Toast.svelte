<script lang="ts">
	import { tick } from 'svelte';

	import { runToastAction, toast } from '#lib/client/toast.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import { keys } from '#lib/ui/keys.ts';
	import { focus } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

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
		const filling = sheet
			? [...sheet.querySelectorAll(FIELDS)]
			: focused?.matches(FIELDS)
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
			const pill = node.firstElementChild;
			if (pill !== null && covers(pill)) node.classList.replace('bottom-toast', 'top-toast-high');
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

	/** Undo from the keyboard leaves focus on the Redo that replaces it. */
	async function act(event: MouseEvent): Promise<void> {
		const keyboard = (event.currentTarget as HTMLElement).matches(':focus-visible');
		runToastAction();
		if (!keyboard) return;
		await tick();
		bar?.querySelector<HTMLElement>('button')?.focus();
	}
</script>

{#if toast.text}
	{#key toast.seq}
		<div
			bind:this={bar}
			class="pointer-events-none absolute inset-x-gutter bottom-toast z-60 flex enter justify-center"
			role="status"
			{@attach dodge}
		>
			<div
				class="pointer-events-auto flex min-h-control max-w-full items-center gap-3 rounded-panel bg-fill pl-3 text-on-fill shadow-float {toast.action ===
				null
					? 'pr-3'
					: 'pr-1'}"
			>
				<span class="my-2 line-clamp-4 wrap-anywhere">{toast.text}</span>
				{#if toast.action !== null}
					<Tooltip
						side="top"
						shortcut={toast.action.kind === 'undo' ? keys('mod', 'z') : keys('mod', 'shift', 'z')}
					>
						{#snippet children(props)}
							<button
								{...props}
								type="button"
								class="shrink-0 self-stretch rounded-box px-2 font-semibold {focus}"
								onclick={act}
							>
								{toast.action?.kind === 'redo' ? common.redo : common.undo}
							</button>
						{/snippet}
					</Tooltip>
				{/if}
			</div>
		</div>
	{/key}
{/if}
