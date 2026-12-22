<script lang="ts">
	import { drafts as words } from '#lib/i18n/drafts.ts';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';

	let {
		label = '',
		text,
		onreplace,
		ondismiss
	}: { label?: string; text: string; onreplace: () => void; ondismiss: () => void } = $props();
</script>

<div class="flex min-w-0 items-center gap-2" data-testid="typed-offer">
	<p class="max-h-24 min-w-0 flex-1 overflow-y-auto text-sm wrap-anywhere text-ink-2" role="status">
		{#if label !== ''}<span class="text-ink-3">{label}</span>{/if}
		{text === '' ? words.youCleared : words.youTyped(text)}
	</p>
	<Button onclick={onreplace}>{words.replace}</Button>
	<IconButton icon="x" label={words.ignore} tooltip={false} onclick={ondismiss} />
</div>
