<script lang="ts">
	import { untrack } from 'svelte';

	import { editText, readValue } from '#lib/client/format.ts';
	import type { FieldFormat, Value } from '#lib/core/model.ts';
	import { todayIso } from '#lib/core/values.ts';
	import { ui as words } from '#lib/i18n/ui.ts';
	import Button from '#lib/ui/Button.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Calendar from '#lib/ui/Calendar.svelte';

	import { dayPicked } from './dates.ts';
	import { stampOf, stampText } from './stamp.ts';

	let {
		field,
		label,
		value,
		seed = '',
		quick = false,
		onchoose
	}: {
		field: FieldFormat;
		label: string;
		value: Value | undefined;
		seed?: string;
		/** Today and yesterday, one tap each. */
		quick?: boolean;
		onchoose: (value: Value) => void;
	} = $props();

	let text = $state(
		untrack(() => seed || (typeof value === 'string' ? editText(field, value) : ''))
	);
	const read = $derived(readValue(field, text));
	const day = $derived(typeof read === 'string' ? read : typeof value === 'string' ? value : null);

	function onkeydown(event: KeyboardEvent): void {
		const kind = stampOf(event);
		if (kind !== null) {
			const stamp = stampText(field, kind === 'time');
			if (stamp === null) return;
			event.preventDefault();
			onchoose(readValue(field, stamp) ?? null);
		} else if (event.key === 'Enter' && read !== undefined) {
			event.preventDefault();
			onchoose(read);
		}
	}
</script>

<div class="flex flex-col gap-3">
	{#if quick}
		<div class="grid grid-cols-2 gap-2">
			{#each [0, 1] as back (back)}
				<Button
					onclick={() => {
						const picked = new Date();
						picked.setDate(picked.getDate() - back);
						onchoose(dayPicked(field, value, todayIso(picked)));
					}}
				>
					{back === 0 ? words.today : words.yesterday}
				</Button>
			{/each}
		</div>
	{/if}
	<Input
		aria-label={label}
		placeholder={label}
		autocomplete="off"
		enterkeyhint="done"
		aria-invalid={(text.trim() !== '' && read === undefined) || undefined}
		bind:value={text}
		{onkeydown}
	/>
	<Calendar value={day} onpick={(picked) => onchoose(dayPicked(field, value, picked))} />
</div>
