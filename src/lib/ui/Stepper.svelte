<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { ui as words } from '#lib/i18n/ui.ts';

	import Icon from './Icon.svelte';
	import { selectAll } from './select-all.ts';
	import { fieldFill, fieldFocusWithin } from './styles.ts';

	let {
		label,
		text,
		size = 'md',
		full = false,
		caption = true,
		id,
		placeholder,
		inputmode = 'decimal',
		invalid = false,
		unit,
		oninput,
		onstep,
		onkeydown,
		onblur
	}: {
		label: string;
		text: string;
		/** `field` is one row of a form, under a label of its own. */
		size?: 'xs' | 'field' | 'sm' | 'md' | 'lg';
		full?: boolean;
		/** The label above the number, from `sm` up; off where a title already names it. */
		caption?: boolean;
		id?: string;
		placeholder?: string;
		inputmode?: HTMLInputAttributes['inputmode'];
		invalid?: boolean;
		unit?: string;
		oninput: (text: string) => void;
		onstep: (direction: 1 | -1) => void;
		onkeydown?: (event: KeyboardEvent) => void;
		onblur?: () => void;
	} = $props();

	const sizes = $derived({
		xs: `h-control font-medium ${full ? 'w-full' : 'w-36'}`,
		field: 'h-cta w-full min-w-0 text-xl',
		sm: 'h-16 text-xl',
		md: 'h-20 text-hero',
		lg: 'h-28 text-hero-lg'
	});
	// In a narrow box the wide buttons give their room to the number.
	const sides = {
		xs: 'w-control',
		field: 'w-control',
		sm: 'w-11',
		md: 'w-11 @3xs:w-18',
		lg: 'w-11 @3xs:w-18'
	};
	// The number's width in ems, on the generous side: past the box's width the font shrinks.
	const ems = $derived(Math.max(1, (text || placeholder || '').length) * 0.65);
	const bare = $derived(size === 'xs' || size === 'field');
	const side = $derived(
		`motion flex ${sides[size]} shrink-0 items-center justify-center rounded-box text-ink transition-colors hover:bg-tint-2`
	);
	const icon = $derived(bare ? 'size-4 text-ink-2' : 'size-5');
</script>

<div class="@container flex rounded-box {fieldFill} {fieldFocusWithin} {sizes[size]}">
	<button type="button" class={side} aria-label={words.minus(label)} onclick={() => onstep(-1)}>
		<Icon name="minus" class={icon} />
	</button>
	<label class="relative flex min-w-0 flex-1 items-center justify-center">
		{#if !bare && caption}
			<span
				class="absolute inset-x-0 top-2 truncate px-1 text-center text-sm font-medium text-ink-3"
			>
				{label}
			</span>
		{/if}
		<span class="@container flex min-w-0 flex-1 self-stretch" style:--ems={ems}>
			<input
				class="w-full min-w-0 self-stretch bg-transparent text-center text-[length:min(1em,calc(100cqi/var(--ems)))] leading-none tighter text-ink outline-none placeholder:font-normal placeholder:text-ink-3 max-sm:text-[length:max(16px,min(1em,calc(100cqi/var(--ems))))] pointer-coarse:text-[length:max(16px,min(1em,calc(100cqi/var(--ems))))] {size ===
				'xs'
					? ''
					: caption && !bare
						? 'pt-3 font-semibold'
						: 'font-semibold'}"
				{id}
				{inputmode}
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
		</span>
		{#if unit}
			<span class="shrink-0 pr-1 text-sm font-normal text-ink-3" aria-hidden="true">{unit}</span>
		{/if}
	</label>
	<button type="button" class={side} aria-label={words.plus(label)} onclick={() => onstep(1)}>
		<Icon name="plus" class={icon} />
	</button>
</div>
