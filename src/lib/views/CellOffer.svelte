<script lang="ts">
	import Popover from '#lib/ui/Popover.svelte';

	import TypedOffer from './TypedOffer.svelte';

	let {
		label,
		text,
		onback,
		onreplace,
		ondismiss
	}: {
		label: string;
		text: string;
		onback: () => void;
		onreplace: () => void;
		ondismiss: () => void;
	} = $props();

	let cell = $state<HTMLElement>();
</script>

<span bind:this={cell} class="pointer-events-none absolute inset-0"></span>
{#if cell}
	<Popover
		open={true}
		anchor={cell}
		{onback}
		aria-label={label}
		side="bottom"
		align="start"
		trapFocus={false}
		hideWhenDetached
		onOpenAutoFocus={(event) => event.preventDefault()}
		onCloseAutoFocus={(event) => event.preventDefault()}
		onInteractOutside={(event) => event.preventDefault()}
		onEscapeKeydown={(event) => event.preventDefault()}
		class="z-30 w-80 max-w-(--bits-popover-content-available-width) p-1 pl-3"
	>
		<TypedOffer {text} {onreplace} {ondismiss} />
	</Popover>
{/if}
