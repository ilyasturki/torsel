<script lang="ts">
	import { backLayer } from '#lib/client/back.ts';
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';

	/** A whole phone screen that brings its own top bar. */
	let { label, onclose, children }: { label: string; onclose: () => void; children: Snippet } =
		$props();

	let content = $state<HTMLElement | null>(null);
</script>

<Dialog.Root bind:open={() => true, (open) => !open && onclose()}>
	<Dialog.Portal>
		<Dialog.Content
			bind:ref={content}
			{@attach backLayer(onclose)}
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				content?.querySelector('input')?.focus();
			}}
			aria-label={label}
			class="fixed inset-0 z-50 flex flex-col bg-raised pt-safe pb-safe outline-none"
		>
			{@render children()}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
