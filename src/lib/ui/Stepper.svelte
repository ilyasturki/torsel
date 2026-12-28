<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { tick } from '#lib/client/haptics.ts';
	import { ui as words } from '#lib/i18n/ui.ts';

	import Icon from './Icon.svelte';
	import { selectAll } from './select-all.ts';
	import { fieldFill, fieldFocusWithin, focus } from './styles.ts';

	let {
		label,
		text,
		id,
		placeholder,
		inputmode = 'decimal',
		enterkeyhint,
		invalid = false,
		unit,
		oninput,
		onstep,
		onkeydown,
		onblur
	}: {
		label: string;
		text: string;
		id?: string;
		placeholder?: string;
		inputmode?: HTMLInputAttributes['inputmode'];
		enterkeyhint?: HTMLInputAttributes['enterkeyhint'];
		invalid?: boolean;
		unit?: string;
		oninput: (text: string) => void;
		onstep: (direction: 1 | -1) => void;
		onkeydown?: (event: KeyboardEvent) => void;
		onblur?: () => void;
	} = $props();

	function press(direction: 1 | -1): void {
		tick();
		onstep(direction);
	}

	const side = `motion flex w-control shrink-0 items-center justify-center rounded-box text-ink transition-colors hover:bg-tint-2 ${focus}`;
</script>

<div class="flex h-control w-full min-w-0 rounded-box {fieldFill} {fieldFocusWithin}" data-enters>
	<button
		type="button"
		data-repeats
		tabindex={-1}
		class={side}
		aria-label={words.minus(label)}
		onclick={() => press(-1)}
	>
		<Icon name="minus" />
	</button>
	<label class="flex min-w-0 flex-1 cursor-text items-baseline justify-center gap-1">
		<input
			class="field-sizing-content h-full max-w-full min-w-8 bg-transparent text-right text-title font-semibold tight text-ink outline-none placeholder:font-normal placeholder:text-ink-3"
			{id}
			{inputmode}
			{enterkeyhint}
			{placeholder}
			autocomplete="off"
			aria-label={label}
			aria-invalid={invalid || undefined}
			value={text}
			oninput={(event) => oninput(event.currentTarget.value)}
			{onkeydown}
			{onblur}
			{@attach selectAll}
		/>
		{#if unit}
			<span class="shrink-0 text-ink-3" aria-hidden="true">{unit}</span>
		{/if}
	</label>
	<button
		type="button"
		data-repeats
		tabindex={-1}
		class={side}
		aria-label={words.plus(label)}
		onclick={() => press(1)}
	>
		<Icon name="plus" />
	</button>
</div>
