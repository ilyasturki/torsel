<script lang="ts">
	import { untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import {
		editText,
		formatDate,
		formatMonth,
		formatNumber,
		formatValue,
		readNumber,
		readValue
	} from '#lib/client/format.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { chartPatch, chartSetup, updateRecord } from '#lib/core/actions.ts';
	import type { Aggregate } from '#lib/core/chart.ts';
	import {
		axisSpan,
		axisTicks,
		bucketAt,
		bucketIndex,
		change,
		figure,
		PERIODS,
		periodPoints,
		rhythm,
		totalled
	} from '#lib/core/chart.ts';
	import type { ChartConfig, Value, ViewDef } from '#lib/core/model.ts';
	import { isDated, isNumeric } from '#lib/core/model.ts';
	import { todayIso } from '#lib/core/values.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { viewName } from '#lib/i18n/names.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { strongColor } from '#lib/ui/colors.ts';
	import Empty from '#lib/ui/Empty.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { focus, menuItem, token } from '#lib/ui/styles.ts';

	import ChartNumber from './ChartNumber.svelte';
	import ChartToken from './ChartToken.svelte';
	import RowSheet from './RowSheet.svelte';

	let {
		tableId,
		view,
		still = false
	}: {
		tableId: string;
		view: ViewDef;
		/** Shown, not set: the landing's showcase. */ still?: boolean;
	} = $props();

	const fixed = $derived(still || app.readOnly);

	let width = $state(720);
	let active = $state<number | null>(null);
	// A tapped point stays, with the button to its rows.
	let pinned = $state(false);
	let months = $state<number | null>(null);
	let listOpen = $state(false);
	let listed = $state<{ x: string; ids: string[] }>({ x: '', ids: [] });
	let rowOpen = $state(false);
	let rowId = $state<string | null>(null);
	// A phone folds the settings into one line.
	let unfolded = $state(false);
	const W = $derived(Math.max(280, Math.round(width)));
	const DOTS = 40;
	const PAD = { top: 12, right: 12, bottom: 28, left: 48 };
	// Slanted labels: their height under the axis, their pitch at the least, their letters at most.
	const SLANT = { drop: 56, pitch: 16, letters: 14, letter: 6.5 };

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});

	const config = $derived.by(() => {
		void app.version;
		return chartSetup(fields, view.config, app.ws.rows(tableId));
	});

	let firstOpen = $state(false);

	$effect(() => {
		if (shell.freshChart !== view.id) return;
		untrack(() => {
			shell.freshChart = null;
			if (wide.current) requestAnimationFrame(() => (firstOpen = true));
		});
	});

	function setChart(patch: ChartConfig): void {
		const current = app.ws.view(view.id);
		if (current === undefined) return;
		const merged = chartPatch(fields, current.config, patch, app.ws.rows(tableId));
		const next = JSON.parse(JSON.stringify(merged)) as Value;
		applyWithUndo(
			updateRecord(app.ws, view.id, { config: next }),
			words.viewChanged(viewName(current))
		);
	}

	const numeric = $derived(
		fields.filter((field) => isNumeric(field.type) || field.type === 'formula')
	);
	const fieldOptions = (list: typeof fields): { value: string; label: string }[] =>
		list.map((field) => ({ value: field.id, label: field.name }));
	const aggregates = Object.keys(words.aggregates) as Aggregate[];
	const buckets = $derived([
		{ value: 'day', label: words.day },
		{ value: 'week', label: words.week },
		{ value: 'month', label: words.month }
	]);
	const bucket = $derived(buckets.find((item) => item.value === (config.bucket ?? 'day')));

	function setAgg(agg: string): void {
		const y = agg !== 'count' && !config.y ? (numeric[0]?.id ?? null) : config.y;
		setChart({ agg: agg as Aggregate, y });
	}

	$effect(() => {
		void view.id;
		untrack(() => {
			unpin();
		});
	});

	const xField = $derived(config.x ? app.ws.field(config.x) : undefined);
	const byDate = $derived(isDated(xField?.type ?? 'text'));

	const all = $derived.by(() => {
		void app.version;
		return app.chart(tableId, config);
	});

	/** Spanning more than a month, so a shorter period shows less. */
	const long = $derived.by(() => {
		if (!byDate || still) return false;
		if ((all?.points.length ?? 0) === 0) return false;
		const xs = [...(all?.points ?? []).map((point) => point.x), todayIso()].sort();
		const day = (x: string): number => bucketIndex(x.length === 7 ? `${x}-01` : x, 'day');
		return day(xs.at(-1) ?? xs[0]) - day(xs[0]) > 31;
	});

	const data = $derived(
		all === null || !long || months === null
			? all
			: { ...all, points: periodPoints(all.points, months, config.bucket, todayIso()) }
	);

	const adds = $derived.by(() => {
		void app.version;
		return app.canAddRows(tableId);
	});

	const empty = $derived.by(() => {
		void app.version;
		return app.ws.rows(tableId).length === 0;
	});

	const colorField = $derived(config.color ? app.ws.field(config.color) : undefined);
	const yField = $derived(config.agg !== 'count' && config.y ? app.ws.field(config.y) : undefined);

	/** An amount as its field shows it; an axis tick stays short, so only a clock or a percent there. */
	function amount(value: number, tick = false): string {
		const short = yField?.type === 'duration' || yField?.type === 'percent';
		return yField === undefined || (tick && !short)
			? formatNumber(value)
			: formatValue(yField, value);
	}

	const xs = $derived([...new Set((data?.points ?? []).map((point) => point.x))]);

	const latest = $derived(all === null ? null : figure(all, config, byDate, todayIso()));

	const series = $derived(
		(data?.series ?? []).map((name, index) => ({
			name,
			color:
				data !== null && data.series.length === 1 && colorField === undefined
					? 'var(--ink)'
					: strongColor(colorField?.choices.find((choice) => choice.name === name)?.color, index)
		}))
	);

	const stacked = $derived.by(() => {
		const totals = new Map<string, number>();
		for (const point of data?.points ?? []) {
			totals.set(point.x, (totals.get(point.x) ?? 0) + point.y);
		}
		return totals;
	});

	const scale = $derived.by(() => {
		const values =
			config.kind === 'bar' ? [...stacked.values()] : (data?.points ?? []).map((point) => point.y);
		if (config.goal !== undefined) values.push(config.goal);
		if (values.length <= 1 && xs.length === 0 && latest !== null) values.push(latest.y);
		const high = Math.max(0, ...values);
		const low = config.kind === 'line' ? Math.min(...values) : 0;
		return axisTicks(Number.isFinite(low) ? low : 0, high, W < 520 ? 3 : 4);
	});
	const yMin = $derived(scale[0]);
	const yMax = $derived(scale.at(-1) ?? 1);

	const at = (x: string, index: number): number =>
		byDate ? bucketIndex(x, config.bucket ?? 'day') : index;
	// Dates stand where their time falls, so a day with nothing leaves its room.
	const units = $derived(xs.map(at));
	/** The first and last unit of the axis: a date one runs up to today, over the period chosen. */
	const domain = $derived.by((): [number, number] => {
		if (byDate && !still && all !== null) {
			return axisSpan(all.points, long ? months : null, config.bucket, todayIso());
		}
		return units.length === 0 ? [0, 0] : [Math.min(...units), Math.max(...units)];
	});
	const first = $derived(domain[0]);
	const slots = $derived(domain[1] - domain[0] + 1);
	/** The widest step drawn as continuous. */
	const hole = $derived(
		byDate
			? rhythm(
					[...new Set((all?.points ?? []).map((point) => at(point.x, 0)))].sort((a, b) => a - b)
				)
			: 1
	);

	const inner = $derived(W - PAD.left - PAD.right);
	const band = $derived(inner / slots);
	const barWidth = $derived(Math.max(1, band * 0.7));

	function unitPos(unit: number): number {
		if (config.kind === 'bar') return PAD.left + band * (unit - first + 0.5);
		return slots <= 1 ? PAD.left + inner / 2 : PAD.left + (inner * (unit - first)) / (slots - 1);
	}

	const xPos = (index: number): number => unitPos(units[index] ?? 0);

	/** Names too long for their bar slant, so each bar keeps its own. */
	const slanted = $derived(
		config.kind === 'bar' &&
			!byDate &&
			band >= SLANT.pitch &&
			xs.some((x) => label(x).length * SLANT.letter > band)
	);
	const bottom = $derived(slanted ? PAD.bottom + SLANT.drop : PAD.bottom);
	const H = $derived((W < 520 ? 220 : 280) + (slanted ? SLANT.drop : 0));
	const shortened = (text: string): string =>
		text.length > SLANT.letters ? `${text.slice(0, SLANT.letters - 1)}…` : text;

	function yPos(value: number): number {
		const tall = H - PAD.top - bottom;
		return PAD.top + tall * (1 - (value - yMin) / (yMax - yMin || 1));
	}

	const colorOf = (name: string): string =>
		series.find((item) => item.name === name)?.color ?? 'var(--ink)';

	const bars = $derived.by(() => {
		const out: { index: number; x: number; y: number; h: number; color: string }[] = [];
		const offsets = new Map<string, number>();
		for (const point of data?.points ?? []) {
			const index = xs.indexOf(point.x);
			const base = offsets.get(point.x) ?? 0;
			offsets.set(point.x, base + point.y);
			const top = yPos(base + point.y);
			out.push({
				index,
				x: xPos(index) - barWidth / 2,
				y: top,
				h: yPos(base) - top,
				color: colorOf(point.series)
			});
		}
		return out;
	});

	/** A stretch with a period missing is drawn faint, so it reads as a gap; few points also get a dot. */
	const lines = $derived(
		series.map((item) => {
			const points = (data?.points ?? [])
				.filter((point) => point.series === item.name)
				.map((point) => {
					const index = xs.indexOf(point.x);
					return { unit: units[index], x: xPos(index), y: yPos(point.y) };
				});
			const alone = (at: number): boolean =>
				(at === 0 || points[at].unit - points[at - 1].unit > hole) &&
				(at === points.length - 1 || points[at + 1].unit - points[at].unit > hole);
			return {
				...item,
				steps: points.slice(1).map((to, at) => ({
					from: points[at],
					to,
					gap: to.unit - points[at].unit > hole
				})),
				dots: points.length <= DOTS ? points : points.filter((_, at) => alone(at))
			};
		})
	);

	function label(x: string): string {
		if (isDated(xField?.type ?? 'text')) {
			return x.length === 7 ? formatMonth(x) : formatDate(x);
		}
		if (xField?.type === 'check') return x === '1' ? words.yes : words.no;
		return x === '' ? words.noValue : x;
	}

	/** A week's Monday alone would read as a day. */
	const named = (x: string): string =>
		byDate && config.bucket === 'week' ? words.weekOf(label(x)) : label(x);

	const per = $derived(
		!fixed
			? ''
			: byDate && config.bucket === 'week'
				? words.perWeek
				: byDate && config.bucket === 'month'
					? words.perMonth
					: byDate
						? ''
						: totalled(config, byDate)
							? words.byField(data?.xName ?? '')
							: words.perField(data?.xName ?? '')
	);
	const valueName = $derived(data === null ? '' : words.chartValue[data.agg](data.yName));

	/** Each tick is where it stands and what it says, every so many units, dates counted back from the last. */
	const xTicks = $derived.by(() => {
		if (all === null || (!byDate && xs.length === 0)) return [];
		const pitch = config.kind === 'bar' ? band : inner / Math.max(1, slots - 1);
		const every = slanted ? 1 : Math.max(1, Math.ceil((byDate ? 96 : 72) / pitch));
		const from = byDate ? (slots - 1) % every : 0;
		const offsets = Array.from(
			{ length: Math.floor((slots - 1 - from) / every) + 1 },
			(_, n) => from + n * every
		);
		return offsets.map((offset) => ({
			x: unitPos(first + offset),
			text: label(byDate ? bucketAt(first + offset, config.bucket) : xs[offset]),
			anchor:
				config.kind === 'bar' || slots === 1
					? ('middle' as const)
					: offset === 0
						? ('start' as const)
						: offset === slots - 1
							? ('end' as const)
							: ('middle' as const)
		}));
	});

	const gap = $derived(
		// A goal is for one bar: a total over categories has nothing left of it.
		config.goal === undefined || latest === null || !byDate ? null : config.goal - latest.y
	);

	const delta = $derived.by(() => {
		void app.version;
		if (all === null || latest === null || !byDate || latest.x === '') return null;
		const found = change(all, config, latest, todayIso(), (from, to) =>
			app.chartSpan(tableId, config, from, to)
		);
		if (found === null) return null;
		const size = Number(Math.abs(found.delta).toPrecision(10));
		const sign = found.delta > 0 ? '+' : found.delta < 0 ? '−' : '±';
		const yesterday =
			found.day !== null && bucketIndex(todayIso(), 'day') - bucketIndex(found.day, 'day') === 1;
		return words.versus(
			`${sign}${amount(size)}`,
			found.day === null ? null : label(found.day),
			found.bucket,
			found.current,
			found.partial,
			yesterday
		);
	});

	const readout = $derived.by(() => {
		if (active === null || xs[active] === undefined) return null;
		const x = xs[active];
		const rows = series
			.map((item) => ({
				...item,
				y: (data?.points ?? []).find((point) => point.x === x && point.series === item.name)?.y
			}))
			.filter((row) => row.y !== undefined);
		return { x, rows, sum: config.kind === 'bar' && rows.length > 1 ? stacked.get(x) : undefined };
	});

	function nearest(event: PointerEvent): number | null {
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const x = ((event.clientX - box.left) / box.width) * W;
		let best: number | null = null;
		for (let index = 0; index < xs.length; index++) {
			if (best === null || Math.abs(xPos(index) - x) < Math.abs(xPos(best) - x)) best = index;
		}
		return best;
	}

	function unpin(): void {
		active = null;
		pinned = false;
	}

	function pointAt(event: PointerEvent): void {
		if (!pinned) active = nearest(event);
	}

	function tap(event: PointerEvent): void {
		const index = nearest(event);
		const same = pinned && index === active;
		active = index;
		pinned = !same && !fixed && index !== null;
	}

	function showRows(): void {
		if (active === null || xs[active] === undefined) return;
		const x = xs[active];
		listed = { x, ids: app.chartRows(tableId, config, x) };
		unpin();
		listOpen = true;
	}

	function setRowOpen(open: boolean): void {
		rowOpen = open;
		if (open) return;
		listed = { ...listed, ids: listed.ids.filter((id) => app.ws.live(id) !== undefined) };
		listOpen = listed.ids.length > 0;
	}

	function openRow(id: string): void {
		listOpen = false;
		rowId = id;
		rowOpen = true;
	}

	function rowName(id: string): string {
		const data = app.ws.live(id)?.data ?? {};
		const primary = app.ws.primaryField(tableId);
		const value = primary === undefined ? null : (data[primary.id] ?? null);
		const title =
			primary === undefined || value === null
				? ''
				: primary.type === 'link'
					? app.ws.rowTitle(id)
					: formatValue(primary, value);
		if (title !== '') return title;
		const dated = byDate ? xField : fields.find((field) => isDated(field.type));
		const day = dated === undefined ? null : (data[dated.id] ?? null);
		return dated === undefined || day === null ? words.untitled : formatValue(dated, day);
	}

	function rowAmount(id: string): string {
		if (yField === undefined) return '';
		const value =
			yField.type === 'formula'
				? app.computed(tableId).get(id)?.[yField.id]
				: app.ws.live(id)?.data[yField.id];
		return typeof value === 'number' ? amount(value) : '';
	}

	function onkeydown(event: KeyboardEvent): void {
		if (xs.length === 0) return;
		if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
			event.preventDefault();
			const by = event.key === 'ArrowRight' ? 1 : -1;
			const from = active ?? (by === 1 ? -1 : xs.length);
			active = Math.min(xs.length - 1, Math.max(0, from + by));
		} else if ((event.key === 'Enter' || event.key === ' ') && active !== null && !fixed) {
			event.preventDefault();
			if (pinned) showRows();
			else pinned = true;
		} else if (event.key === 'Escape') {
			unpin();
		}
	}

	function onfocusout(event: FocusEvent): void {
		const box = event.currentTarget as HTMLElement;
		if (!box.contains(event.relatedTarget as Node | null)) unpin();
	}

	// Shifted by as much of its own width as the point is across, the bubble never leaves the chart.
	const tipAt = $derived(active === null ? 0 : (xPos(active) / W) * 100);

	const goalText = $derived(
		config.goal === undefined ? words.addGoal : words.goalOf(amount(config.goal))
	);
	const goalEdit = $derived(
		config.goal === undefined
			? ''
			: yField === undefined
				? formatNumber(config.goal, { edit: true, grouping: false })
				: editText(yField, config.goal)
	);
	const summary = $derived.by(() => {
		const parts: Record<string, string> = {
			agg: words.aggregates[config.agg ?? 'count'],
			y: yField?.name ?? words.pickField,
			x: xField?.name ?? words.pickField,
			bucketToken: bucket?.label.toLocaleLowerCase() ?? ''
		};
		return words
			.chartLine(config.agg !== 'count', byDate, yField?.name ?? '')
			.replace(/<(\w+)>\.<\/\1>/gu, (_, tag: string) => parts[tag]);
	});
	function readGoal(raw: string): number | null {
		const value = yField === undefined ? readNumber(raw) : readValue(yField, raw);
		return typeof value === 'number' ? value : null;
	}
</script>

{#snippet goalControl()}
	<ChartNumber
		label={words.goal}
		text={goalText}
		value={goalEdit}
		placeholder={words.goal}
		read={readGoal}
		onset={(goal) => setChart({ goal: goal ?? undefined })}
	/>
{/snippet}

<div class="flex min-h-full flex-col gap-1 p-6 max-sm:p-4">
	{#if fixed}
		{#if data !== null}<span class="font-medium text-ink-3">{valueName}</span>{/if}
	{:else}
		<button
			type="button"
			class="{token} justify-between gap-2 sm:hidden"
			aria-expanded={unfolded}
			aria-controls="chart-settings"
			onclick={() => (unfolded = !unfolded)}
		>
			<span class="min-w-0 truncate">{summary}</span>
			<Icon name={unfolded ? 'chevron-up' : 'chevron-down'} />
		</button>
		<div
			id="chart-settings"
			class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 {unfolded
				? 'max-sm:mt-1'
				: 'max-sm:hidden'}"
		>
			<p class="flex flex-wrap items-center gap-1 text-ink-3" data-testid="chart-line">
				<Rich text={words.chartLine(config.agg !== 'count', byDate, yField?.name ?? '')}>
					{#snippet agg(_: string)}
						<ChartToken
							bind:open={firstOpen}
							label={words.calculation}
							text={words.aggregates[config.agg ?? 'count']}
							options={aggregates.map((value) => ({ value, label: words.aggregates[value] }))}
							value={config.agg ?? 'count'}
							onpick={setAgg}
						/>
					{/snippet}
					{#snippet y(_: string)}
						<ChartToken
							label={words.of}
							text={yField?.name ?? words.pickField}
							options={fieldOptions(numeric)}
							value={config.y ?? ''}
							onpick={(field) => setChart({ y: field })}
						/>
					{/snippet}
					{#snippet x(_: string)}
						<ChartToken
							label={words.xAxis}
							text={xField?.name ?? words.pickField}
							options={fieldOptions(
								fields.filter(
									(field) => isDated(field.type) || field.type === 'choice' || field.id === config.x
								)
							)}
							value={config.x ?? ''}
							onpick={(field) => setChart({ x: field })}
						/>
					{/snippet}
					{#snippet bucketToken(_: string)}
						<ChartToken
							label={words.groupDatesBy}
							text={bucket?.label.toLocaleLowerCase() ?? ''}
							options={buckets}
							value={config.bucket ?? 'day'}
							onpick={(value) => setChart({ bucket: value as ChartConfig['bucket'] })}
						/>
					{/snippet}
				</Rich>
			</p>
			<div class="flex flex-wrap items-center gap-2">
				<Segmented
					label={words.chartKind}
					items={[
						{
							id: 'bar',
							label: words.bars,
							active: config.kind === 'bar',
							onclick: () => setChart({ kind: 'bar' })
						},
						{
							id: 'line',
							label: words.line,
							active: config.kind === 'line',
							onclick: () => setChart({ kind: 'line' })
						}
					]}
				/>
				<ChartToken
					label={words.colourBy}
					text={words.chartColour(colorField?.name ?? null)}
					options={[
						{ value: '', label: words.oneSeries },
						...fieldOptions(fields.filter((field) => field.type === 'choice'))
					]}
					value={config.color ?? ''}
					onpick={(field) => setChart({ color: field || null })}
				/>
				{#if config.kind === 'line' && byDate}
					<ChartNumber
						label={words.rollingAverage}
						text={config.rolling ? words.rollingOf(config.rolling) : words.noRolling}
						value={config.rolling ? String(config.rolling) : ''}
						placeholder="7"
						read={(raw) => {
							const days = readNumber(raw);
							return days !== null && Number.isInteger(days) && days > 1 ? days : null;
						}}
						onset={(rolling) => setChart({ rolling })}
					/>
				{/if}
			</div>
		</div>
	{/if}
	{#if data === null}
		<Empty
			text={empty ? words.noData : xField === undefined ? words.chartNoAxis : words.chartUnset}
		>
			{#if adds && empty}
				<Button variant="primary" onclick={() => (shell.newRow = true)}>{words.newRow}</Button>
			{/if}
		</Empty>
	{:else}
		{#if latest !== null}
			<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
				<p class="text-hero-lg leading-none font-semibold tighter">{amount(latest.y)}</p>
				{#if gap !== null}
					<span class="text-lg text-ink-2" data-testid="chart-gap">
						{gap >= 0 ? words.left(amount(gap)) : words.over(amount(-gap))}
					</span>
				{/if}
				{#if app.readOnly && config.goal !== undefined}
					<span class="text-lg text-ink-3">{goalText}</span>
				{/if}
				{#if !fixed}
					{@render goalControl()}
				{/if}
			</div>
		{:else if !fixed && byDate}
			<div class="mt-1">{@render goalControl()}</div>
		{/if}
		<p class="text-ink-2 {delta === null ? 'mb-3' : ''}">
			{[
				latest === null || latest.x === ''
					? ''
					: latest.x === todayIso() && config.bucket !== 'week'
						? words.today
						: named(latest.x),
				per,
				config.rolling && config.kind === 'line' ? words.rolling(config.rolling) : ''
			]
				.filter((part) => part !== '')
				.join(', ')}
		</p>
		{#if delta !== null}
			<p class="mb-3 text-ink-2" data-testid="chart-change">{delta}</p>
		{/if}

		{#if long}
			<div class="mb-2">
				<Segmented
					label={words.period}
					items={[...PERIODS, null].map((count) => ({
						id: String(count),
						label: count === null ? words.allTime : words.months(count),
						active: months === count,
						onclick: () => {
							months = count;
							unpin();
						}
					}))}
				/>
			</div>
		{/if}
		{#if all === null || all.points.length === 0}
			<Empty text={words.noData}>
				{#if adds}
					<Button variant="primary" onclick={() => (shell.newRow = true)}>{words.newRow}</Button>
				{/if}
			</Empty>
		{:else}
			<div class="relative" bind:clientWidth={width} {onfocusout}>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<svg
					viewBox="0 0 {W} {H}"
					width={W}
					height={H}
					class="block w-full touch-pan-y rounded-box outline-none select-none {focus}"
					role="img"
					aria-label={words.chartName(valueName, data.xName)}
					tabindex="0"
					onpointermove={pointAt}
					onpointerdown={tap}
					onpointerleave={(event) => {
						if (event.pointerType === 'mouse' && !pinned) active = null;
					}}
					{onkeydown}
				>
					{#each scale as tick (tick)}
						<line
							x1={PAD.left}
							x2={W - PAD.right}
							y1={yPos(tick)}
							y2={yPos(tick)}
							stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
						/>
						<text
							x={PAD.left - 8}
							y={yPos(tick) + 4}
							text-anchor="end"
							font-size="11.5"
							fill="var(--ink-3)"
						>
							{amount(tick, true)}
						</text>
					{/each}

					{#if config.kind === 'bar'}
						{#if active !== null}
							<rect
								x={xPos(active) - band / 2}
								y={PAD.top}
								width={band}
								height={H - PAD.top - bottom}
								fill="var(--tint)"
							/>
						{/if}
						{#each bars as bar, index (index)}
							<rect
								x={bar.x}
								y={bar.y}
								width={barWidth}
								height={Math.max(0, bar.h - (series.length > 1 ? 1 : 0))}
								fill={bar.color}
								opacity={active === null || active === bar.index ? 1 : 0.55}
							/>
						{/each}
					{:else}
						{#if active !== null}
							<line
								x1={xPos(active)}
								x2={xPos(active)}
								y1={PAD.top}
								y2={H - bottom}
								stroke="var(--rule-strong)"
							/>
						{/if}
						{#each lines as line (line.name)}
							{#each line.steps as step (step.to.unit)}
								<line
									x1={step.from.x}
									y1={step.from.y}
									x2={step.to.x}
									y2={step.to.y}
									stroke={line.color}
									stroke-width={step.gap ? 1 : 2}
									stroke-opacity={step.gap ? 0.35 : 1}
									stroke-linecap="round"
									data-step={step.gap ? 'gap' : 'next'}
								/>
							{/each}
							{#each line.dots as dot (dot.unit)}
								<circle cx={dot.x} cy={dot.y} r="3" fill={line.color} />
							{/each}
						{/each}
						{#if readout !== null && active !== null}
							{#each readout.rows as row (row.name)}
								<circle
									cx={xPos(active)}
									cy={yPos(row.y ?? 0)}
									r="4"
									fill={row.color}
									stroke="var(--raised)"
									stroke-width="2"
								/>
							{/each}
						{/if}
					{/if}

					{#if config.goal !== undefined}
						<line
							x1={PAD.left}
							x2={W - PAD.right}
							y1={yPos(config.goal)}
							y2={yPos(config.goal)}
							stroke="var(--ink-2)"
							stroke-dasharray="4 4"
							data-testid="chart-goal"
						/>
					{/if}

					{#each xTicks as tick (tick.x)}
						<text
							x={tick.x}
							y={slanted ? H - bottom + 14 : H - 8}
							text-anchor={slanted ? 'end' : tick.anchor}
							transform={slanted ? `rotate(-45 ${tick.x} ${H - bottom + 14})` : undefined}
							font-size="11.5"
							fill="var(--ink-3)"
						>
							{slanted ? shortened(tick.text) : tick.text}
						</text>
					{/each}
				</svg>

				{#if readout !== null}
					<div
						class="absolute top-0 z-10 flex w-max max-w-full min-w-32 flex-col gap-1 rounded-panel bg-float px-3 py-2 whitespace-nowrap shadow-float {pinned
							? ''
							: 'pointer-events-none'}"
						style="left: {tipAt}%; translate: -{tipAt}%"
						data-testid="chart-readout"
					>
						<span class="text-sm text-ink-3">{named(readout.x)}</span>
						{#each readout.rows as row (row.name)}
							<span class="flex items-center gap-2 tabular-nums">
								{#if series.length > 1}
									<span class="h-0.5 w-3 shrink-0 rounded-box" style="background: {row.color}"
									></span>
								{/if}
								<span class="font-semibold">{amount(row.y ?? 0)}</span>
								{#if series.length > 1}
									<span class="truncate text-ink-2">{row.name || words.noValue}</span>
								{/if}
							</span>
						{/each}
						{#if readout.sum !== undefined}
							<span class="flex items-center gap-2 border-t border-rule pt-1 tabular-nums">
								<span class="font-semibold">{amount(readout.sum)}</span>
								<span class="text-ink-2">{words.total}</span>
							</span>
						{/if}
						{#if pinned}
							<Button class="mt-1" onclick={showRows}>{words.showRows}</Button>
						{/if}
					</div>
				{/if}
			</div>

			{#if series.length > 1}
				<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
					{#each series as item (item.name)}
						<span class="inline-flex items-center gap-2">
							<span class="size-mark rounded-box" style="background: {item.color}"></span>
							{item.name || words.noValue}
						</span>
					{/each}
				</div>
			{/if}
		{/if}
	{/if}
</div>

<Dialog
	bind:open={listOpen}
	title={listed.x === '' && !byDate ? words.noValue : named(listed.x)}
	readFirst
>
	<ul class="flex flex-col">
		{#each listed.ids as id (id)}
			<li>
				<button type="button" class="{menuItem} w-full hover:bg-tint-2" onclick={() => openRow(id)}>
					<span class="min-w-0 flex-1 truncate text-left">{rowName(id)}</span>
					<span class="shrink-0 text-ink-2 tabular-nums">{rowAmount(id)}</span>
				</button>
			</li>
		{/each}
	</ul>
</Dialog>
{#if rowOpen}
	<RowSheet bind:open={() => rowOpen, setRowOpen} {tableId} {rowId} order={listed.ids} />
{/if}
