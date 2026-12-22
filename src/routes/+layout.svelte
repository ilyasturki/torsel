<script lang="ts">
	import '../app.css';

	import { loadAnalytics } from '#lib/client/analytics.ts';
	import { keepFieldInView } from '#lib/client/keyboard.ts';
	import Tooltips from '#lib/ui/Tooltips.svelte';

	let { children } = $props();

	$effect(() => loadAnalytics());

	$effect(() => keepFieldInView());
</script>

<Tooltips>
	{@render children()}
</Tooltips>
