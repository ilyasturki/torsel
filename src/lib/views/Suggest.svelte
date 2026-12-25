<script lang="ts" module>
	import type { Found } from '#lib/core/lookup.ts';

	export type Suggestion = {
		key: string;
		label: string;
		detail?: string;
		found?: Found;
		/** Runs instead of filling the box: an offer, not a value. */
		act?: () => void;
	};

	/** Where a run of suggestions comes from, named over it. */
	export type Source = { name: string; options: Suggestion[] };
</script>

<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { Outside } from '#lib/client/lookup.svelte.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import Input from '#lib/ui/Input.svelte';

	import SuggestList from './SuggestList.svelte';

	let {
		text,
		sources,
		field,
		area = false,
		label,
		id,
		oninput,
		onpick,
		onkeydown,
		...rest
	}: Omit<HTMLInputAttributes, 'oninput' | 'onkeydown'> & {
		text: string;
		sources: Source[];
		/** The text field typed into: its `lookup` adds outside suggestions under the others. */
		field: FieldDef;
		area?: boolean;
		label: string;
		oninput: (text: string, box: HTMLInputElement) => void;
		onpick: (option: Suggestion) => void;
		onkeydown?: (event: KeyboardEvent) => void;
	} = $props();

	const uid = $props.id();
	const outside = new Outside();

	let open = $state(false);
	let box = $state<HTMLInputElement>();
	let list = $state<SuggestList>();
	let active = $state<string>();

	const all = $derived(outside.source === null ? sources : [...sources, outside.source]);
	const shown = $derived(open && all.length > 0);

	function close(): void {
		open = false;
		outside.clear();
	}

	$effect(() => () => outside.clear());
</script>

<div class="min-w-0">
	<Input
		{...rest}
		bind:ref={box}
		{id}
		role="combobox"
		aria-label={label}
		aria-autocomplete="list"
		aria-expanded={shown}
		aria-controls="{uid}-list"
		aria-activedescendant={active}
		autocomplete="off"
		value={text}
		oninput={(event) => {
			open = true;
			outside.ask(field, event.currentTarget.value, area);
			oninput(event.currentTarget.value, event.currentTarget);
		}}
		onblur={close}
		onkeydown={(event) => {
			if (!list?.onkeydown(event)) onkeydown?.(event);
		}}
	/>
	{#if shown && box}
		<SuggestList
			bind:this={list}
			bind:active
			anchor={box}
			sources={all}
			credit={outside.source === null ? '' : outside.credit}
			{label}
			id="{uid}-list"
			onpick={(option) => {
				close();
				onpick(option);
			}}
			onclose={close}
		/>
	{/if}
</div>
