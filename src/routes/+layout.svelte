<script lang="ts">
	import '../app.css';

	import { Tooltip } from 'bits-ui';

	import { loadAnalytics } from '#lib/client/analytics.ts';
	import { keepFieldInView } from '#lib/client/keyboard.ts';

	let { children } = $props();

	$effect(() => loadAnalytics());

	$effect(() => keepFieldInView());
</script>

<Tooltip.Provider delayDuration={500} disableHoverableContent>
	{@render children()}
</Tooltip.Provider>
