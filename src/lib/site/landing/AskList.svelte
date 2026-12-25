<script lang="ts">
	import { page } from '$app/state';

	import { site as t } from '#lib/i18n/site.ts';

	import Paper from './Paper.svelte';
	import { spending } from './spending.ts';
	import Window from './Window.svelte';
	import { decimal } from './words.ts';

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');
	const rows = $derived(spending(t));
	const money = (value: number): string => decimal(value, locale, 2);
	const total = (ids: string[]): number =>
		rows.filter((row) => ids.includes(row.id)).reduce((sum, row) => sum + row.value, 0);

	const questions = $derived.by(() => {
		const all = rows.map((row) => row.id);
		const top = rows.reduce((best, row) => (row.value > best.value ? row : best));
		return [
			{
				id: 'food',
				text: t.askFood,
				rows: ['groceries', 'coffee'],
				answer: money(total(['groceries', 'coffee']))
			},
			{ id: 'all', text: t.askAll, rows: all, answer: money(total(all)) },
			{
				id: 'top',
				text: t.askBiggest,
				rows: [top.id],
				answer: `${top.name} ${money(top.value)}`
			}
		];
	});

	let asked = $state('food');
	const current = $derived(questions.find((question) => question.id === asked));
</script>

<div class="flex w-full flex-col items-center gap-10 md:flex-row md:justify-center lg:gap-16">
	<Paper sheet="slip" alt={t.slipAlt} width={362} height={900} class="w-40 -rotate-3 md:w-56" />
	<Window class="w-full max-w-md">
		<table class="w-full border-collapse text-base">
			<caption class="bg-canvas px-4 py-3 text-left font-semibold">{t.spending}</caption>
			<thead class="sr-only">
				<tr>
					<th scope="col">{t.item}</th>
					<th scope="col">{t.amount}</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.id)}
					<tr
						class="border-b border-rule transition-colors motion-slow {current?.rows.includes(
							row.id
						)
							? 'bg-selected'
							: ''}"
						data-marked={current?.rows.includes(row.id)}
					>
						<td class="h-10 px-4">{row.name}</td>
						<td class="h-10 px-4 text-right">{money(row.value)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<div class="flex flex-col gap-1.5 bg-canvas p-2" role="group" aria-label={t.questions}>
			{#each questions as question (question.id)}
				<button
					type="button"
					class="min-h-control rounded-box px-3 text-left text-base font-medium transition-colors motion {question.id ===
					asked
						? 'bg-selected'
						: 'bg-button hover:bg-button-hover'}"
					aria-pressed={question.id === asked}
					onclick={() => (asked = question.id)}
				>
					{question.text}
				</button>
			{/each}
		</div>
		<p class="px-4 py-4 text-hero leading-none font-semibold tighter" aria-live="polite">
			{current?.answer}
		</p>
	</Window>
</div>
