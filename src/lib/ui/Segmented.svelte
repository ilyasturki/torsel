<script lang="ts" module>
	import type { BrandName } from './Brand.svelte';

	export type SegmentedItem = {
		id: string;
		label: string;
		/** Drawn before the label, from `sm` up. */
		brand?: BrandName;
		active?: boolean;
		onclick: () => void;
	};
</script>

<script lang="ts">
	import Brand from './Brand.svelte';
	import { chip, chipOff, chipOn } from './styles.ts';

	let {
		items,
		label,
		class: extra = ''
	}: {
		items: SegmentedItem[];
		label: string;
		class?: string;
	} = $props();
</script>

<div
	class="grid w-full max-w-prose auto-cols-fr grid-flow-col gap-1 {extra}"
	role="group"
	aria-label={label}
>
	{#each items as item (item.id)}
		<button
			type="button"
			class="{chip} min-w-0 justify-center px-2 {item.active ? chipOn : chipOff}"
			aria-pressed={item.active === true}
			onclick={item.onclick}
		>
			{#if item.brand}
				<span class="contents max-sm:hidden"><Brand name={item.brand} /></span>
			{/if}
			<span class="truncate">{item.label}</span>
		</button>
	{/each}
</div>
