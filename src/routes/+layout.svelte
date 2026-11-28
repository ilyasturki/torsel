<script lang="ts">
	import '../app.css';

	import { Tooltip } from 'bits-ui';

	import { loadAnalytics } from '#lib/client/analytics.ts';

	let { children } = $props();

	$effect(() => loadAnalytics());
</script>

<Tooltip.Provider delayDuration={500} disableHoverableContent>
	{@render children()}
</Tooltip.Provider>
