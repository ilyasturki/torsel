<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	import Icon, { type IconName } from './Icon.svelte';
	import { focus } from './styles.ts';

	let {
		href,
		value,
		icon,
		chosen = false,
		expanded,
		disabled = false,
		chevron = true,
		onclick,
		oncontextmenu,
		tall = false,
		children,
		end,
		...rest
	}: HTMLAttributes<HTMLElement> & {
		/** Where it leads; without one it is a button. */
		href?: string;
		/** What it holds now, in grey on its right. */
		value?: string;
		icon?: IconName;
		chosen?: boolean;
		/** Set on a row that opens what is under it. */
		expanded?: boolean;
		disabled?: boolean;
		/** Off where the line says it leads somewhere without one. */
		chevron?: boolean;
		onclick?: (event: MouseEvent) => void;
		oncontextmenu?: (event: MouseEvent) => void;
		/** Room for a second line under the name. */
		tall?: boolean;
		children: Snippet;
		end?: Snippet;
	} = $props();

	const current = $derived(chosen ? (rest['aria-current'] ?? 'page') : undefined);
	const line = $derived(
		`flex ${tall ? 'min-h-16' : 'min-h-row'} w-full min-w-0 items-center gap-3 border-b border-rule px-4 py-2 text-left transition-colors motion last:border-b-0 hover:bg-tint disabled:text-ink-3 disabled:hover:bg-transparent ${focus} ${chosen ? 'bg-selected mark-selected' : ''} ${expanded ? 'font-semibold mark-selected' : ''}`
	);
</script>

{#snippet inside()}
	{#if icon}<Icon name={icon} class="size-4 text-ink-3" />{/if}
	<span class="min-w-0 flex-auto truncate">{@render children()}</span>
	{#if value}<span class="max-w-1/2 shrink-0 truncate text-ink-3">{value}</span>{/if}
	{@render end?.()}
	{#if href !== undefined && chevron}<Icon name="chevron" class="size-4 text-ink-3" />{/if}
{/snippet}

{#if href !== undefined}
	<a {...rest} {href} class={line} aria-current={current} {onclick}>
		{@render inside()}
	</a>
{:else}
	<button
		{...rest}
		type="button"
		class={line}
		aria-current={current}
		aria-expanded={expanded ?? rest['aria-expanded']}
		{disabled}
		{onclick}
		{oncontextmenu}
	>
		{@render inside()}
	</button>
{/if}
