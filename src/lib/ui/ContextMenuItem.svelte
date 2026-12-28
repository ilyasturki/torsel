<script lang="ts">
	import { ContextMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';

	import Icon, { type IconName } from './Icon.svelte';
	import { menuItem } from './styles.ts';

	let { icon, onSelect, children }: { icon: IconName; onSelect: () => void; children: Snippet } =
		$props();
</script>

<ContextMenu.Item class={menuItem} {onSelect}>
	<Icon name={icon} class="size-4 text-ink-3" />{@render children()}
</ContextMenu.Item>
