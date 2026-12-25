<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { dismissedPicker } from '#lib/client/events.ts';
	import { beforeLeaving } from '#lib/client/leaving.ts';
	import { common } from '#lib/i18n/common.ts';
	import { grid as words } from '#lib/i18n/grid.ts';

	import Popover from '#lib/ui/Popover.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	type PickerOption = { id: string; label: string; color?: string | null };

	let {
		label,
		options,
		value,
		values = null,
		seed,
		creatable,
		onpick,
		onkeep,
		oncancel,
		onquery
	}: {
		label: string;
		options: PickerOption[];
		value: string | null;
		/** Several picks, toggled in place and kept when the picker closes. */
		values?: string[] | null;
		seed: string;
		creatable: boolean;
		onpick: (value: string | string[] | null, down: number, right: number) => void;
		onkeep: (down: number, right: number) => void;
		oncancel: () => void;
		onquery: (query: string) => void;
	} = $props();

	// Filtering narrows a long list: no list a person reads needs more than this at once.
	const SHOWN = 100;
	// As in Entry: past this many options a search earns the phone keyboard's space.
	const NO_KEYBOARD = 12;

	type Item = { key: string; value: string | null; label: string; color?: string | null };

	let query = $state(untrack(() => seed));
	const multiple = untrack(() => values !== null);
	let picked = $state(untrack(() => values ?? []));
	let input = $state<HTMLInputElement>();
	let list = $state<HTMLElement>();

	const needle = $derived(query.trim().toLowerCase());

	const items = $derived.by((): Item[] => {
		const known = new Set(options.map((option) => option.id));
		const added = picked
			.filter((name) => !known.has(name))
			.map((name) => ({ id: name, label: name, color: null }));
		const matching = [...options, ...added]
			.filter((option) => needle === '' || option.label.toLowerCase().includes(needle))
			.slice(0, SHOWN)
			.map((option) => ({
				key: `option ${option.id}`,
				value: option.id,
				label: option.label,
				color: option.color
			}));
		const clear =
			needle === '' && value !== null && !multiple
				? [{ key: 'clear', value: null, label: common.clear }]
				: [];
		const create =
			creatable && needle !== '' && !options.some((option) => option.label.toLowerCase() === needle)
				? [{ key: 'create', value: query.trim(), label: words.addOption(query.trim()) }]
				: [];
		return [...clear, ...matching, ...create];
	});

	const initial = JSON.stringify(untrack(() => values ?? []));

	function toggle(item: Item): void {
		const name = item.value;
		if (name === null) return;
		picked = picked.includes(name) ? picked.filter((one) => one !== name) : [...picked, name];
		query = '';
	}

	// Closing removes the input, and its blur closes again: only the first end counts.
	let ended = false;

	function end(chose: boolean): void {
		if (!ended && !chose) dismissedPicker('cell');
		ended = true;
	}

	function pick(next: string | string[] | null, down: number, right: number): void {
		end(true);
		onpick(next, down, right);
	}

	function choose(item: Item, down: number, right: number): void {
		if (multiple) toggle(item);
		else pick(item.value, down, right);
	}

	function keep(down: number, right: number): void {
		end(false);
		onkeep(down, right);
	}

	function cancel(): void {
		end(false);
		oncancel();
	}

	function done(down: number, right: number): void {
		end(JSON.stringify(picked) !== initial);
		onpick(picked.length === 0 ? null : picked, down, right);
	}

	let active = $state(0);

	// Picks toggled in place are kept when the picker closes, and the page going closes it.
	onMount(() =>
		beforeLeaving(() => {
			if (multiple) done(0, 0);
		})
	);

	$effect(() => {
		void needle;
		active = untrack(() =>
			needle === ''
				? Math.max(
						0,
						items.findIndex((item) => item.value === value)
					)
				: 0
		);
	});

	$effect(() => {
		list?.children[active]?.scrollIntoView({ block: 'nearest' });
	});

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			active = Math.min(items.length - 1, Math.max(0, active + step));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const item = items.at(active);
			if (item !== undefined) choose(item, event.shiftKey ? -1 : 1, 0);
			else if (multiple) done(0, 0);
			else cancel();
		} else if (event.key === 'Tab') {
			event.preventDefault();
			const item = items.at(active);
			const right = event.shiftKey ? -1 : 1;
			if (multiple) done(0, right);
			else if (needle !== '' && item !== undefined) pick(item.value, 0, right);
			else keep(0, right);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			if (multiple) done(0, 0);
			else cancel();
		}
	}
</script>

<Input
	bare
	bind:ref={input}
	bind:value={query}
	oninput={(event) => onquery(event.currentTarget.value)}
	{@attach (node: HTMLInputElement) => {
		node.focus();
		node.setSelectionRange(node.value.length, node.value.length);
	}}
	class="absolute inset-y-0 -right-px left-0 z-1 h-full bg-raised px-3 ring-2 ring-accent outline-none ring-inset"
	role="combobox"
	aria-label={label}
	aria-expanded="true"
	aria-autocomplete="list"
	aria-controls="grid-picker"
	aria-activedescendant="grid-picker-{active}"
	inputmode={options.length <= NO_KEYBOARD ? 'none' : undefined}
	placeholder={multiple
		? picked.join(', ') || label
		: (options.find((option) => option.id === value)?.label ?? label)}
	{onkeydown}
	onblur={() => (multiple ? done(0, 0) : cancel())}
/>

{#if input}
	<Popover
		open={true}
		anchor={input}
		onback={() => (multiple ? done(0, 0) : cancel())}
		side="bottom"
		align="start"
		sideOffset={2}
		trapFocus={false}
		onOpenAutoFocus={(event) => event.preventDefault()}
		onCloseAutoFocus={(event) => event.preventDefault()}
		onInteractOutside={(event) => event.preventDefault()}
		onEscapeKeydown={(event) => event.preventDefault()}
		class="z-30 w-64 max-w-full"
	>
		<div
			bind:this={list}
			id="grid-picker"
			role="listbox"
			aria-label={label}
			aria-multiselectable={multiple}
			tabindex="-1"
			class="max-h-64 overflow-y-auto p-1"
			onmousedown={(event) => event.preventDefault()}
		>
			{#each items as item, index (item.key)}
				<button
					type="button"
					id="grid-picker-{index}"
					role="option"
					aria-selected={multiple
						? item.value !== null && picked.includes(item.value)
						: index === active}
					tabindex="-1"
					class="flex h-control w-full min-w-0 items-center rounded-box px-2 text-left {index ===
					active
						? 'bg-tint-2'
						: 'hover:bg-tint'} {item.value === null ? 'text-ink-3' : ''}"
					onclick={() => choose(item, 0, 0)}
				>
					{#if !item.key.startsWith('option')}
						<span class="truncate">{item.label}</span>
					{:else}
						<Chip name={item.label} color={item.color ?? null} />
					{/if}
					{#if multiple && item.value !== null && picked.includes(item.value)}
						<Icon name="check" class="ml-auto size-4 text-ink-3" />
					{/if}
				</button>
			{:else}
				<p class="flex h-control items-center px-2 text-ink-3">{words.noMatch}</p>
			{/each}
		</div>
	</Popover>
{/if}
