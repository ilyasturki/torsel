<script lang="ts">
	import { untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { chartSetup } from '#lib/core/actions.ts';
	import type { ViewDef } from '#lib/core/model.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Spark from '#lib/ui/Spark.svelte';
	import { focus, secondary } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	import { screenName } from './views.ts';

	let { charts }: { charts: ViewDef[] } = $props();

	const SHOWN = { line: 30, bar: 8 };

	function drawing(view: ViewDef) {
		const config = chartSetup(app.ws.fields(view.table), view.config, app.ws.rows(view.table));
		const data = app.chart(view.table, config);
		const kind = config.kind === 'bar' ? 'bar' : 'line';
		const at = new Map<string, number[]>();
		for (const { x, y } of data?.points ?? []) {
			if (typeof y === 'number') at.set(String(x), [...(at.get(String(x)) ?? []), y]);
		}
		// One stroke for all the series of a point: their total where they add up, else their mean.
		const adds = config.agg === 'sum' || config.agg === 'count';
		const values = [...at.values()].map((ys) => {
			const total = ys.reduce((sum, y) => sum + y, 0);
			return adds ? total : total / ys.length;
		});
		return { view, kind, values: values.slice(-SHOWN[kind]) } as const;
	}

	// A drawing copies every row of the table: after a change it waits for them to stop.
	const QUIET_MS = 1000;
	let settled = $state(untrack(() => app.version));

	$effect(() => {
		const version = app.version;
		const wait = setTimeout(() => (settled = version), QUIET_MS);
		return () => clearTimeout(wait);
	});

	const which = $derived(charts.map((view) => view.id).join());

	/** The first chart with a shape to show, else the first. */
	const chart = $derived.by(() => {
		void settled;
		void which;
		void app.ready;
		return untrack(() => {
			let first: ReturnType<typeof drawing> | undefined;
			for (const view of charts) {
				const drawn = drawing(view);
				if (drawn.values.length > 1) return drawn;
				first ??= drawn;
			}
			return first;
		});
	});

	const label = $derived.by(() => {
		void app.version;
		return chart === undefined ? '' : words.seeChart(screenName(chart.view));
	});
</script>

{#if chart !== undefined}
	<Tooltip text={label}>
		{#snippet children(props)}
			<a
				{...props}
				href={tableUrl(chart.view.table, chart.view.id)}
				aria-label={label}
				data-chart-mini
				class="inline-flex h-control w-20 shrink-0 items-center justify-center rounded-box transition-colors motion {secondary} {focus}"
			>
				{#if chart.values.length > 1}
					<span class="contents" aria-hidden="true">
						<Spark kind={chart.kind} values={chart.values} {label} width={60} />
					</span>
				{:else}
					<Icon name="view-chart" />
				{/if}
			</a>
		{/snippet}
	</Tooltip>
{/if}
