<script lang="ts">
	import { backLayer } from '#lib/client/back.ts';
	import { Dialog } from 'bits-ui';
	import { flushSync } from 'svelte';
	import type { Snippet } from 'svelte';

	import { dismissEarlierToast, holdSheet } from '#lib/client/toast.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import { ui as words } from '#lib/i18n/ui.ts';

	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';
	import { pulled } from './pull.ts';

	let {
		open = $bindable(false),
		title,
		description,
		dirty = false,
		typeOnOpen = true,
		wide = false,
		readFirst = false,
		screen = false,
		onsubmit,
		onCloseAutoFocus,
		children,
		actions,
		footer
	}: {
		open?: boolean;
		title: string;
		description?: string;
		dirty?: boolean;
		/** False keeps a touch keyboard down on open, for a sheet whose first field is optional. */
		typeOnOpen?: boolean;
		wide?: boolean | 'people';
		/** Opens on the sheet itself, no field in edit, for content read before it is changed. */
		readFirst?: boolean;
		/** Takes the whole phone screen, closed from the top left. */
		screen?: boolean;
		onsubmit?: () => void;
		/** Called as the sheet hands focus back to what opened it; preventing it keeps focus where an action put it. */
		onCloseAutoFocus?: (event: Event) => void;
		children: Snippet;
		actions?: Snippet;
		footer?: Snippet;
	} = $props();

	let body: HTMLElement | undefined = $state();
	let confirming = $state(false);
	let before: HTMLElement | null = null;
	let repeatedClick = false;

	function ask(): void {
		before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		confirming = true;
	}

	function keepEditing(): void {
		flushSync(() => (confirming = false));
		before?.focus();
	}

	$effect(() => {
		if (open) {
			confirming = false;
			dismissEarlierToast();
			return holdSheet();
		}
	});

	function focusFirstControl(event: Event): void {
		event.preventDefault();
		if (readFirst || (!typeOnOpen && matchMedia('(pointer: coarse)').matches)) {
			body?.closest<HTMLElement>('[role=dialog]')?.focus();
			return;
		}
		body
			?.querySelector<HTMLElement>('[data-autofocus], input:not([type="file"]), select, textarea')
			?.focus();
	}

	function guard(event: Event): void {
		if (dirty && !confirming) {
			event.preventDefault();
			ask();
		}
	}

	function holdOutside(event: Event): void {
		if (dirty) {
			event.preventDefault();
			if (!confirming) ask();
		}
	}

	function close(): void {
		if (dirty && !confirming) {
			ask();
		} else {
			open = false;
		}
	}

	const BOXES =
		'input:not([type="checkbox"], [type="radio"], [type="file"], [type="hidden"]), textarea';

	const boxes = (): HTMLInputElement[] =>
		[...(body?.querySelectorAll<HTMLInputElement>(BOXES) ?? [])].filter(
			(box) => !box.disabled && !box.readOnly
		);

	// A phone keyboard's key says where it goes: the next box, then done. A form that says so itself keeps its say.
	function hint(event: FocusEvent): void {
		const box = event.target;
		if (onsubmit === undefined || !(box instanceof HTMLInputElement)) return;
		if (box.enterKeyHint !== '' && box.dataset.walk === undefined) return;
		if (!matchMedia('(pointer: coarse)').matches) return;
		box.dataset.walk = '';
		box.enterKeyHint = boxes().at(-1) === box ? 'done' : 'next';
	}

	function onkeydown(event: KeyboardEvent): void {
		if (
			onsubmit === undefined ||
			confirming ||
			event.key !== 'Enter' ||
			event.isComposing ||
			event.defaultPrevented
		) {
			return;
		}

		const target = event.target as HTMLInputElement;
		if (target.dataset.walk !== undefined && target.enterKeyHint === 'next') {
			event.preventDefault();
			const all = boxes();
			all[all.indexOf(target) + 1]?.focus();
			return;
		}

		const submits =
			target === event.currentTarget ||
			(target instanceof HTMLInputElement && target.type !== 'file') ||
			(target.tagName === 'TEXTAREA' && (event.ctrlKey || event.metaKey));

		if (submits) {
			event.preventDefault();
			onsubmit();
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay
			class="fades fixed inset-0 z-40 bg-scrim"
			onmousedown={(event) => {
				event.preventDefault();
				repeatedClick = event.detail > 1;
			}}
		/>
		<Dialog.Content
			preventBodyPointerEvents={false}
			{@attach open ? backLayer(() => (confirming ? keepEditing() : close())) : undefined}
			{@attach pulled(close)}
			class="rises fixed inset-x-0 bottom-0 z-50 flex max-h-sheet-max flex-col rounded-panel bg-float pb-safe shadow-float outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-[calc(100vw-2rem)] {wide ===
			'people'
				? 'sm:w-sheet-people'
				: wide
					? 'sm:w-sheet-wide'
					: 'sm:w-sheet'} {screen
				? 'max-sm:top-0 max-sm:max-h-none max-sm:rounded-none max-sm:pt-safe'
				: ''} sm:pops sm:-translate-x-1/2 sm:-translate-y-1/2 sm:pb-0"
			onOpenAutoFocus={focusFirstControl}
			{onCloseAutoFocus}
			onEscapeKeydown={guard}
			onInteractOutside={(event) => {
				// The second click of the double-click that opened it lands outside.
				if (
					repeatedClick ||
					(event.target instanceof Element && event.target.closest('[role="status"]'))
				) {
					event.preventDefault();
				} else {
					holdOutside(event);
				}
			}}
			{onkeydown}
			onfocusin={hint}
		>
			<div
				class="relative flex shrink-0 items-center gap-3 p-4 pb-2 {screen
					? 'max-sm:gap-1 max-sm:px-1 max-sm:pt-2'
					: ''}"
			>
				{#if screen}
					<IconButton
						icon="arrow-left"
						label={common.close}
						tooltip={false}
						class="sm:hidden"
						onclick={close}
					/>
				{/if}
				<Dialog.Title class="min-w-0 flex-1 truncate text-title font-semibold tight">
					{title}
				</Dialog.Title>
				{@render actions?.()}
				<IconButton
					icon="x"
					label={common.close}
					tooltip={false}
					class={screen ? 'max-sm:hidden' : ''}
					onclick={close}
				/>
				{#if confirming}
					<div
						class="absolute inset-x-0 top-full z-10 flex flex-wrap items-center justify-end gap-2 border-b border-hair bg-float px-4 pb-2"
						role="alertdialog"
						aria-label={words.discardChanges}
					>
						<span class="min-w-0 flex-1 font-medium sm:flex-none">{words.discardYours}</span>
						<Button onclick={() => (open = false)}>{words.discard}</Button>
						<Button {@attach (node: HTMLButtonElement) => node.focus()} onclick={keepEditing}>
							{words.keepEditing}
						</Button>
					</div>
				{/if}
			</div>
			<div
				bind:this={body}
				inert={confirming}
				class="min-h-0 flex-1 overflow-y-auto p-4 pt-2 transition-opacity motion {confirming
					? 'opacity-40'
					: ''}"
			>
				{#if description}
					<Dialog.Description class="mb-3 text-ink-3">{description}</Dialog.Description>
				{/if}
				{@render children()}
			</div>
			{#if footer}
				<div class="flex shrink-0 gap-2 p-4 pt-2">
					{@render footer()}
				</div>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
