<script lang="ts" module>
	export type Suggestion = { key: string; label: string; detail?: string };

	/** Where a run of suggestions comes from, named over it. */
	export type Source = { name: string; options: Suggestion[] };
</script>

<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import Input from '#lib/ui/Input.svelte';
	import { popup } from '#lib/ui/styles.ts';

	let {
		text,
		sources,
		label,
		id,
		oninput,
		onpick,
		...rest
	}: Omit<HTMLInputAttributes, 'oninput'> & {
		text: string;
		sources: Source[];
		label: string;
		oninput: (text: string) => void;
		onpick: (option: Suggestion, source: string) => void;
	} = $props();

	const uid = $props.id();

	let open = $state(false);
	let at = $state(-1);

	const flat = $derived(
		sources.flatMap((source) => source.options.map((option) => ({ option, source: source.name })))
	);
	const shown = $derived(open && flat.length > 0);

	function pick(index: number): void {
		const found = flat[index];
		if (found === undefined) return;
		open = false;
		at = -1;
		onpick(found.option, found.source);
	}

	function onkeydown(event: KeyboardEvent): void {
		if (!shown || event.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const by = event.key === 'ArrowDown' ? 1 : -1;
			at = Math.max(-1, Math.min(flat.length - 1, at + by));
		} else if (event.key === 'Enter' && at >= 0) {
			event.preventDefault();
			pick(at);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			open = false;
		}
	}
</script>

<div class="relative min-w-0">
	<Input
		{...rest}
		{id}
		role="combobox"
		aria-label={label}
		aria-autocomplete="list"
		aria-expanded={shown}
		aria-controls="{uid}-list"
		aria-activedescendant={shown && at >= 0 ? `${uid}-${at}` : undefined}
		autocomplete="off"
		value={text}
		oninput={(event) => {
			open = true;
			at = -1;
			oninput(event.currentTarget.value);
		}}
		onblur={() => (open = false)}
		{onkeydown}
	/>
	{#if shown}
		<div
			id="{uid}-list"
			role="listbox"
			aria-label={label}
			class="{popup} absolute inset-x-0 top-full mt-1"
		>
			{#each sources as source (source.name)}
				{#if source.options.length > 0}
					<div role="group" aria-label={source.name}>
						<p class="px-2 py-1 text-sm font-medium text-ink-3" aria-hidden="true">
							{source.name}
						</p>
						{#each source.options as option (option.key)}
							{@const index = flat.findIndex((item) => item.option === option)}
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div
								id="{uid}-{index}"
								role="option"
								tabindex="-1"
								aria-selected={index === at}
								class="flex min-h-control cursor-default flex-col justify-center rounded-box px-2 py-1 transition-colors motion select-none hover:bg-tint-2 aria-selected:bg-tint-2"
								onpointerdown={(event) => event.preventDefault()}
								onclick={() => pick(index)}
							>
								<span class="truncate">{option.label}</span>
								{#if option.detail}
									<span class="truncate text-sm text-ink-3">{option.detail}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			{/each}
		</div>
	{/if}
</div>
