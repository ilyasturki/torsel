<script lang="ts">
	import type { ViewDef } from '#lib/core/model.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import { mergeProps } from '#lib/ui/props.ts';
	import Popover from '#lib/ui/Popover.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { focus } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	import RulesEditor from './RulesEditor.svelte';

	let { view }: { view: ViewDef } = $props();

	let open = $state(false);
	let panel = $state<HTMLElement | null>(null);

	const label = $derived(words.filter);
	const count = $derived((view.config.filters ?? []).length);
</script>

<Popover
	bind:open
	bind:ref={panel}
	side="bottom"
	align="end"
	role="dialog"
	aria-label={label}
	tabindex={-1}
	onOpenAutoFocus={(event) => {
		// Its first field would open selected; the panel takes focus and Tab walks in.
		event.preventDefault();
		panel?.focus();
	}}
	class="z-40 flex w-xl max-w-full flex-col gap-2 p-3"
>
	{#snippet trigger(popover)}
		<Tooltip text={label} disabled={open}>
			{#snippet children(props)}
				<button
					{...mergeProps(props, popover)}
					type="button"
					aria-label={count > 0 ? `${label} (${count})` : label}
					data-rules="filter"
					class="inline-flex h-control min-w-control shrink-0 items-center justify-center gap-1 rounded-box px-2 text-ink-2 transition-colors motion hover:bg-tint hover:text-ink aria-expanded:bg-tint-2 aria-expanded:text-ink {count >
					0
						? 'bg-tint-2 text-ink'
						: ''} {focus}"
				>
					<Icon name="filter" />
					{#if count > 0}<span class="text-sm font-medium tabular-nums">{count}</span>{/if}
				</button>
			{/snippet}
		</Tooltip>
	{/snippet}
	<span class="text-sm font-medium text-ink-2">{label}</span>
	<RulesEditor viewId={view.id} kind="filter" />
</Popover>
