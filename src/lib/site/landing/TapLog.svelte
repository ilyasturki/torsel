<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';
	import Stepper from '#lib/ui/Stepper.svelte';

	import Paper from './Paper.svelte';
	import Phone from './Phone.svelte';
	import { decimal } from './words.ts';

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');

	const earlier = $derived([
		{ id: 4, day: t.tuesday, km: 5 },
		{ id: 3, day: t.saturday, km: 7.6 },
		{ id: 2, day: t.wednesday, km: 6.1 },
		{ id: 1, day: t.sunday, km: 5.2 }
	]);

	let km = $state(5);
	let draft = $state<string | null>(null);
	let added = $state<{ id: number; km: number }[]>([]);
	const rows = $derived(
		[...added.map((row) => ({ id: row.id, day: t.today, km: row.km })), ...earlier].slice(0, 7)
	);
	const text = $derived(draft ?? decimal(km, locale, 1));

	function step(direction: 1 | -1): void {
		draft = null;
		km = Math.max(0.5, Math.round((km + direction * 0.5) * 10) / 10);
	}

	function type(value: string): void {
		draft = value;
		const typed = Number(value.replace(',', '.'));
		if (Number.isFinite(typed) && typed > 0 && typed < 1000) km = typed;
	}
</script>

<div class="flex w-full flex-col items-center gap-10 md:flex-row md:justify-center lg:gap-16">
	<Paper
		sheet="runs"
		alt={t.runsAlt}
		width={480}
		height={702}
		pin="-top-13 right-1"
		class="mt-6 w-44 -rotate-3 md:mt-0 md:w-56"
	/>
	<Phone class="h-145 w-full max-w-80">
		<p class="px-4 pb-3 text-base font-semibold">{t.runs}</p>
		<ol class="min-h-0 flex-1 overflow-hidden bg-raised">
			{#each rows as row (row.id)}
				<li
					class="flex h-12 items-center justify-between border-b border-rule px-4 text-base {row.id >
					4
						? 'enter bg-selected'
						: ''}"
				>
					<span class="text-ink-3">{row.day}</span>
					<span class="font-medium">{decimal(row.km, locale, 1)} {t.km}</span>
				</li>
			{/each}
		</ol>
		<div class="flex flex-col gap-2 bg-raised p-3 pb-6">
			<Stepper
				label={t.distance}
				{text}
				unit={t.km}
				size="md"
				full
				oninput={type}
				onstep={step}
				onblur={() => (draft = null)}
			/>
			<button
				type="button"
				class="h-14 rounded-box bg-accent text-base font-semibold text-on-accent transition-[scale,opacity] motion hover:opacity-90 active:scale-[0.98]"
				onclick={() => (added = [{ id: added.length + 5, km }, ...added])}
			>
				{t.add}
			</button>
		</div>
	</Phone>
</div>
