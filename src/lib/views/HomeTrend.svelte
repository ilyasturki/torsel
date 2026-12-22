<script lang="ts">
	import { formatDate, formatMonth } from '#lib/client/format.ts';
	import { shiftDay, type Figure } from '#lib/core/figure.ts';
	import { home as words } from '#lib/i18n/home.ts';

	let { figure, today }: { figure: Figure; today: string } = $props();

	const WIDTH = 200;
	const HEIGHT = 34;
	// A longer silence than this breaks the line rather than inventing the days between.
	const GAP_DAYS = 21;
	const DAY = 86_400_000;

	const bars = $derived.by(() => {
		if (figure.kind !== 'day' || figure.week.every((point) => point.y === 0)) return null;
		const top = Math.max(figure.goal ?? 0, ...figure.week.map((point) => point.y));
		const width = (WIDTH - 6 * 4) / 7;
		return {
			from: formatDate(figure.week[0].day),
			goal: figure.goal === null ? null : HEIGHT - (figure.goal / top) * (HEIGHT - 1),
			rects: figure.week.map((point, at) => {
				const height = (Math.max(0, point.y) / top) * (HEIGHT - 1);
				return {
					x: at * (width + 4),
					y: HEIGHT - height,
					width,
					height,
					today: point.day === today
				};
			})
		};
	});

	const line = $derived.by(() => {
		if (figure.kind !== 'value') return null;
		const yearAgo = shiftDay(today, -365);
		const points = figure.history.filter((point) => point.day >= yearAgo);
		if (points.length < 2) return null;
		const from = points[0].day;
		const last = points[points.length - 1];
		const to = last.day > today ? last.day : today;
		const start = Date.parse(from);
		const span = Date.parse(to) - start || 1;
		const low = Math.min(...points.map((point) => point.y));
		const high = Math.max(...points.map((point) => point.y));
		const x = (day: string): number => 2 + ((Date.parse(day) - start) / span) * (WIDTH - 4);
		const y = (value: number): number =>
			high === low ? HEIGHT / 2 : HEIGHT - 3 - ((value - low) / (high - low)) * (HEIGHT - 6);
		let before = start;
		const path = points
			.map((point) => {
				const at = Date.parse(point.day);
				const broken = at - before > GAP_DAYS * DAY || point === points[0];
				before = at;
				// A point between two gaps still shows, as a zero-length stroke with round ends.
				return `${broken ? 'M' : 'L'}${x(point.day)} ${y(point.y)}${broken ? 'h0' : ''}`;
			})
			.join('');
		const young = span < 60 * DAY;
		return {
			path,
			x: x(last.day),
			y: y(last.y),
			from: young ? formatDate(from) : formatMonth(from),
			to: young ? (to === today ? words.today : formatDate(to)) : formatMonth(to)
		};
	});
</script>

{#if bars !== null || line !== null}
	<span class="flex w-50 flex-col gap-0.5">
		<svg
			viewBox="0 0 {WIDTH} {HEIGHT}"
			width={WIDTH}
			height={HEIGHT}
			class="block overflow-visible"
			role="img"
			aria-label={bars !== null
				? words.lastDays
				: words.trendRange(line?.from ?? '', line?.to ?? '')}
		>
			{#if bars !== null}
				{#each bars.rects as rect, at (at)}
					<rect
						x={rect.x}
						y={rect.y}
						width={rect.width}
						height={rect.height}
						fill={rect.today ? 'var(--ink)' : 'var(--rule-strong)'}
					/>
				{/each}
				{#if bars.goal !== null}
					<line x1="0" x2={WIDTH} y1={bars.goal} y2={bars.goal} stroke="var(--ink-3)" />
				{/if}
			{:else if line !== null}
				<path
					d={line.path}
					fill="none"
					stroke="var(--ink-2)"
					stroke-width="1.3"
					stroke-linejoin="round"
					stroke-linecap="round"
				/>
				<circle cx={line.x} cy={line.y} r="2.5" fill="var(--ink)" />
			{/if}
		</svg>
		<span class="flex justify-between text-xs text-ink-3">
			<span>{bars !== null ? bars.from : line?.from}</span>
			<span>{bars !== null ? words.today : line?.to}</span>
		</span>
	</span>
{/if}
