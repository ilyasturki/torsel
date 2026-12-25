<script lang="ts" module>
	export type SegmentedItem = {
		id: string;
		label: string;
		active?: boolean;
		onclick: () => void;
	};
</script>

<script lang="ts">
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
			<span class="truncate">{item.label}</span>
		</button>
	{/each}
</div>
