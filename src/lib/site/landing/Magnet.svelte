<script lang="ts">
	import { DARK, picture } from './pictures.ts';

	let { class: className = '' }: { class?: string } = $props();
</script>

<picture class="site-magnet pointer-events-none block {className}">
	<source media={DARK} srcset={picture('magnet-night')} />
	<img src={picture('magnet-day')} alt="" width="262" height="262" class="block h-auto w-full" />
</picture>
