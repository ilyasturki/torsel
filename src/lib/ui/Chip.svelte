<script lang="ts">
	import { tag } from './colors.ts';

	let {
		name,
		color = null,
		whole = false
	}: {
		name: string;
		color?: string | null;
		/** Wraps a long name rather than cut it. */
		whole?: boolean;
	} = $props();
</script>

<span
	class="inline-flex {whole ? 'min-h-5' : 'h-5'} max-w-full min-w-0 items-center {color === null
		? ''
		: 'rounded-box px-1.5 text-sm font-medium'}"
	style={color === null ? undefined : tag(color)}
>
	<span class={whole ? 'line-clamp-6 wrap-anywhere hyphens-auto' : 'truncate'}>{name}</span>
</span>
