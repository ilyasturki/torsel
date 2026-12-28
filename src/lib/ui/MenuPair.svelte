<script lang="ts" generics="Value extends string">
	import { DropdownMenu } from 'bits-ui';

	import Icon, { type IconName } from './Icon.svelte';
	import { menuItem } from './styles.ts';

	let {
		options,
		value,
		onpick
	}: {
		options: { value: Value; label: string; icon: IconName }[];
		value: Value | null;
		/** Picking the pressed one again picks nothing. */
		onpick: (value: Value | null) => void;
	} = $props();
</script>

<div class="flex gap-1">
	{#each options as option (option.value)}
		{@const pressed = option.value === value}
		<DropdownMenu.Item
			class="{menuItem} flex-1 justify-center gap-2! {pressed
				? 'bg-fill text-on-fill data-highlighted:bg-fill'
				: 'bg-button data-highlighted:bg-button-hover'}"
			aria-current={pressed ? 'true' : undefined}
			onSelect={() => onpick(pressed ? null : option.value)}
		>
			<Icon name={option.icon} class="size-4" />
			{option.label}
		</DropdownMenu.Item>
	{/each}
</div>
