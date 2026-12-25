<script lang="ts">
	import { tick } from 'svelte';

	import Popover from '#lib/ui/Popover.svelte';

	import type { Source, Suggestion } from './Suggest.svelte';

	let {
		anchor,
		sources,
		credit = '',
		label,
		id,
		active = $bindable(),
		onpick,
		onclose
	}: {
		/** The box the name is typed in: it keeps the focus. */
		anchor: HTMLElement;
		sources: Source[];
		/** What the outside source asks to be shown under its suggestions. */
		credit?: string;
		label: string;
		id: string;
		active?: string;
		onpick: (option: Suggestion) => void;
		onclose: () => void;
	} = $props();

	const flat = $derived(sources.flatMap((source) => source.options));

	// Held by key: answers that arrive under the highlight leave it on its option.
	let chosen = $state<string | null>(null);
	const at = $derived(flat.findIndex((option) => option.key === chosen));

	let panel = $state<HTMLElement | null>(null);
	let box = $state<HTMLElement>();
	let side = $state<'top' | 'bottom'>('bottom');
	// The popover caps itself to the room on its side, so an answer that arrives later never
	// overflows it and it would not turn over: the side is picked from the uncapped height.
	$effect(() => {
		void flat;
		if (!panel || !box) return;
		const height = panel.offsetHeight - box.clientHeight + box.scrollHeight;
		const room = (): { above: number; below: number } => {
			const { top, bottom } = anchor.getBoundingClientRect();
			const view = window.visualViewport?.height ?? window.innerHeight;
			// The popover's offset and collision padding.
			return { above: top - 12, below: view - bottom - 12 };
		};
		let { above, below } = room();
		// A phone keyboard centers the box, which can leave neither half of the screen tall enough.
		if (height > above && height > below && matchMedia('(pointer: coarse)').matches) {
			anchor.scrollIntoView({ block: 'end' });
			if (height > room().above) anchor.scrollIntoView({ block: 'start' });
			({ above, below } = room());
		}
		side = height > below && above > below ? 'top' : 'bottom';
	});

	$effect(() => {
		active = at < 0 ? undefined : `${id}-${at}`;
		return () => (active = undefined);
	});

	function pick(option: Suggestion): void {
		if (option.act === undefined) {
			onpick(option);
			return;
		}
		onclose();
		option.act();
	}

	/** The box's keys that belong to the list; true when this one did. */
	export function onkeydown(event: KeyboardEvent): boolean {
		if (event.isComposing) return false;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			const next = Math.max(
				-1,
				Math.min(flat.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1))
			);
			chosen = flat[next]?.key ?? null;
			void tick().then(() =>
				document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' })
			);
		} else if (event.key === 'Enter' && at >= 0) {
			pick(flat[at]);
		} else if (event.key === 'Escape') {
			event.stopPropagation();
			onclose();
		} else {
			return false;
		}
		event.preventDefault();
		return true;
	}
</script>

<Popover
	open={true}
	still
	{anchor}
	onback={onclose}
	role="presentation"
	bind:ref={panel}
	{side}
	align="start"
	trapFocus={false}
	onOpenAutoFocus={(event) => event.preventDefault()}
	onCloseAutoFocus={(event) => event.preventDefault()}
	onInteractOutside={(event) => event.preventDefault()}
	onEscapeKeydown={(event) => event.preventDefault()}
	class="z-50 flex max-h-(--bits-popover-content-available-height) w-(--bits-popover-anchor-width) min-w-64 flex-col p-1"
	onpointerdown={(event) => event.preventDefault()}
>
	<div bind:this={box} {id} role="listbox" aria-label={label} class="min-h-0 overflow-y-auto">
		{#each sources as source, place (place)}
			<div role="group" aria-label={source.name}>
				<p class="px-2 py-1 text-sm font-medium text-ink-3" aria-hidden="true">
					{source.name}
				</p>
				{#each source.options as option (option.key)}
					{@const index = flat.indexOf(option)}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div
						id="{id}-{index}"
						role="option"
						tabindex="-1"
						aria-selected={index === at}
						class="flex min-h-control cursor-default flex-col justify-center rounded-box px-2 py-1 transition-colors motion select-none hover:bg-tint-2 aria-selected:bg-tint-2"
						onclick={() => pick(option)}
					>
						<span class="truncate">{option.label}</span>
						{#if option.detail}
							<span class="line-clamp-2 text-sm break-words text-ink-3">{option.detail}</span>
						{/if}
					</div>
				{/each}
			</div>
		{/each}
	</div>
	{#if credit !== ''}
		<p class="shrink-0 px-2 pt-1 text-sm text-ink-3">{credit}</p>
	{/if}
</Popover>
