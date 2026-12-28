<script lang="ts">
	import Ring from './Ring.svelte';

	let { words }: { words: string } = $props();
</script>

<b class="w" data-doubt>
	{words}
	<svg class="ink-doubt" viewBox="0 0 20 34">
		<path
			d="M3.5 10.500C3.2 5.2 6.6 2.6 10.6 2.700c4.2.100 7 3 6.5 6.8-.5 4.2-5.7 5.5-6.9 9.3-.4 1.3-.3 2.6-.2 4.200M9.7 30.200l.300.3"
		/>
	</svg>
	<Ring />
</b>
