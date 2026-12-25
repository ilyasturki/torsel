<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';
	import { views } from '#lib/i18n/views.ts';
	import Segmented from '#lib/ui/Segmented.svelte';

	import Paper from './Paper.svelte';
	import Window from './Window.svelte';
	import { decimal } from './words.ts';

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');

	const GOAL = 72;
	const series = {
		month: [74.6, 74.4, 74.5, 74.1, 74.2, 73.9, 74, 73.7, 73.5, 73.6, 73.4, 73.2, 73.3, 73.1],
		quarter: [77.2, 76.8, 76.4, 76.5, 75.9, 75.6, 75.2, 74.9, 74.6, 74.5, 74.1, 73.8, 73.5, 73.1],
		year: [82.4, 81.6, 81.9, 80.7, 79.8, 79.1, 78, 77.4, 76.6, 75.9, 74.8, 74.2, 73.6, 73.1]
	};
	type Span = keyof typeof series;
	const END = Date.UTC(2026, 11, 20);
	const days: Record<Span, number> = { month: 28, quarter: 91, year: 364 };

	let span = $state<Span>('quarter');

	const spans = $derived(
		(['month', 'quarter', 'year'] as const).map((id) => ({
			id,
			label: t[id],
			active: span === id,
			onclick: () => (span = id)
		}))
	);

	const WIDTH = 600;
	const HEIGHT = 260;
	const values = $derived(series[span]);
	const top = $derived(Math.max(...values) + 0.6);
	const y = (value: number): number => ((top - value) / (top - GOAL + 0.6)) * HEIGHT;
	const points = $derived(
		values.map((value, i) => [8 + (i / (values.length - 1)) * (WIDTH - 16), y(value)])
	);
	const path = $derived(points.map(([x, at], i) => `${i === 0 ? 'M' : 'L'}${x} ${at}`).join(''));
	const last = $derived(points.at(-1) ?? [0, 0]);
	const weight = (value: number): string => `${decimal(value, locale, 1)} ${t.kg}`;
	const date = (back: number): string =>
		new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'short',
			year: span === 'year' ? 'numeric' : undefined,
			timeZone: 'UTC'
		}).format(END - back * 86_400_000);
	const from = $derived(date(days[span]));
</script>

<div class="flex w-full flex-col items-center gap-10 md:flex-row md:justify-center lg:gap-16">
	<Paper
		sheet="weight"
		alt={t.weightAlt}
		width={640}
		height={437}
		pin="-top-7 left-4"
		class="w-60 rotate-2 md:w-72"
	/>
	<Window class="w-full max-w-2xl">
		<p class="bg-canvas px-4 py-3 font-semibold">{t.weight}</p>
		<div class="flex flex-col gap-4 px-4 py-5 sm:px-6">
			<div class="flex flex-wrap items-baseline justify-between gap-x-4">
				<p class="text-hero leading-none font-semibold tighter">{weight(73.1)}</p>
				<p class="font-medium text-ink-3">{views.left(weight(73.1 - GOAL))}</p>
			</div>
			<div class="relative">
				<svg
					viewBox="0 0 {WIDTH} {HEIGHT}"
					class="block h-auto w-full overflow-visible"
					role="img"
					aria-label={t.trend(weight(values[0]!), weight(73.1))}
				>
					<line
						x1="0"
						x2={WIDTH}
						y1={y(GOAL)}
						y2={y(GOAL)}
						class="stroke-accent"
						stroke-width="2"
						stroke-dasharray="6 6"
						vector-effect="non-scaling-stroke"
					/>
					<path
						d={path}
						fill="none"
						class="stroke-ink transition-[d] motion-slow"
						stroke-width="2.5"
						stroke-linejoin="round"
						vector-effect="non-scaling-stroke"
					/>
					<rect x={last[0]! - 6} y={last[1]! - 6} width="12" height="12" class="fill-accent" />
				</svg>
				<p
					class="absolute left-0 -translate-y-full pb-1 font-medium text-accent"
					style:top="{(y(GOAL) / HEIGHT) * 100}%"
				>
					{t.goal(weight(GOAL))}
				</p>
			</div>
			<p class="-mt-2 flex justify-between text-sm text-ink-3">
				<span>{from}</span>
				<span>{date(0)}</span>
			</p>
			<div class="-mx-3.5 flex justify-center sm:mx-0">
				<Segmented items={spans} label={t.span} />
			</div>
		</div>
	</Window>
</div>
