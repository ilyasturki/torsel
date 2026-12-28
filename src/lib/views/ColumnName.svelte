<script lang="ts">
	import { views as words } from '#lib/i18n/views.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { focus } from '#lib/ui/styles.ts';

	let { name, onclick }: { name: string; onclick: () => void } = $props();
</script>

<button
	type="button"
	class="flex min-h-control min-w-control items-center gap-1 justify-self-start rounded-box text-left text-sm text-ink-3 {focus}"
	aria-label={words.optionsOf(name)}
	{onclick}
>
	<span class="line-clamp-2 min-w-0">{name}</span>
	<Icon name="chevron-down" class="size-3 shrink-0" />
</button>
