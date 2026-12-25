<script lang="ts">
	import { backLayer } from '#lib/client/back.ts';
	import { holdSheet } from '#lib/client/toast.svelte.ts';
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';

	import { wide } from './media.svelte.ts';
	import { pulled } from './pull.ts';

	let {
		open = $bindable(false),
		title,
		onclose,
		onCloseAutoFocus,
		children
	}: {
		open?: boolean;
		title: string;
		/** A swipe, the backdrop or Escape closed it; not called when the owner sets `open` itself. */
		onclose?: () => void;
		onCloseAutoFocus?: (event: Event) => void;
		children: Snippet;
	} = $props();

	// Past this far down, or this fast in px/ms, a released drag closes the drawer.
	const CLOSE_AT = 96;
	const FLING = 0.5;

	let sheet = $state<HTMLElement | null>(null);
	let drag = $state(0);
	let dragging = $state(false);
	let start = { y: 0, at: 0 };

	$effect(() => {
		if (!open) return;
		drag = 0;
		return holdSheet();
	});

	function dismiss(): void {
		if (!open) return;
		open = false;
		onclose?.();
	}

	function ondown(event: PointerEvent): void {
		// On a phone a finger is `pulled`'s, which takes the whole sheet.
		if (event.button !== 0 || (event.pointerType === 'touch' && !wide.current)) return;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		start = { y: event.clientY, at: event.timeStamp };
		dragging = true;
	}

	function onmove(event: PointerEvent): void {
		if (dragging) drag = Math.max(0, event.clientY - start.y);
	}

	function onup(event: PointerEvent): void {
		if (!dragging) return;
		dragging = false;
		const speed = drag / Math.max(1, event.timeStamp - start.at);
		if (drag > CLOSE_AT || (drag > 8 && speed > FLING)) dismiss();
		else drag = 0;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="fades fixed inset-0 z-50 bg-scrim" />
		<Dialog.Content
			preventBodyPointerEvents={false}
			{@attach open ? backLayer(dismiss) : undefined}
			{@attach pulled(dismiss)}
			bind:ref={sheet}
			class="rises fixed inset-x-0 bottom-0 z-50 flex max-h-sheet-max flex-col rounded-panel bg-float pb-safe shadow-float outline-none {dragging
				? 'transition-none'
				: ''}"
			style="translate: 0 {drag}px"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				sheet?.focus();
			}}
			{onCloseAutoFocus}
			onEscapeKeydown={(event) => {
				event.preventDefault();
				dismiss();
			}}
			onInteractOutside={(event) => {
				event.preventDefault();
				if (!(event.target instanceof Element && event.target.closest('[role="status"]'))) {
					dismiss();
				}
			}}
		>
			<div
				class="flex shrink-0 cursor-grab touch-none flex-col items-center gap-2 px-4 pt-2 pb-3 select-none"
				role="presentation"
				data-drawer-handle
				onpointerdown={ondown}
				onpointermove={onmove}
				onpointerup={onup}
				onpointercancel={onup}
			>
				<span class="h-1 w-10 rounded-box bg-edge" aria-hidden="true"></span>
				<Dialog.Title class="w-full truncate text-title font-semibold tight">{title}</Dialog.Title>
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
				{@render children()}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
