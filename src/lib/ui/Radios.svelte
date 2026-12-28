<script lang="ts" generics="T extends string">
	import { checkbox } from './styles.ts';

	let {
		options,
		value,
		label,
		disabled = false,
		class: extra = '',
		onpick
	}: {
		options: readonly { value: T; label: string }[];
		value: T | undefined;
		label: string;
		disabled?: boolean;
		class?: string;
		onpick: (value: T) => void;
	} = $props();

	const name = $props.id();
</script>

<div class="flex {extra}" role="radiogroup" aria-label={label}>
	{#each options as option (option.value)}
		<label class="flex min-h-control items-center gap-2">
			<input
				type="radio"
				{name}
				class={checkbox}
				checked={value === option.value}
				{disabled}
				onchange={() => onpick(option.value)}
			/>
			{option.label}
		</label>
	{/each}
</div>
