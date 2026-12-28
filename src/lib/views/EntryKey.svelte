<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { common } from '#lib/i18n/common.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Input from '#lib/ui/Input.svelte';
	import { nextChoice, swatch } from '#lib/ui/colors.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { FEW, leading } from '#lib/ui/leading.ts';
	import Select from '#lib/ui/Select.svelte';
	import { chip, chipOff, chipOn } from '#lib/ui/styles.ts';

	import ColumnName from './ColumnName.svelte';

	let {
		field,
		value,
		used,
		keeps = false,
		onpick,
		onname
	}: {
		field: FieldDef;
		value: Value;
		/** The values rows hold, the most used first. */
		used: string[];
		/** A second tap on the picked one leaves it: the row cannot do without. */
		keeps?: boolean;
		onpick: (value: Value) => void;
		onname?: () => void;
	} = $props();

	const SEARCHED = 12;

	const owned = $derived.by(() => {
		void app.version;
		return app.owns(field.table);
	});

	let all = $state(false);
	let search = $state('');
	let adding = $state(false);
	let fresh = $state('');

	const listed = $derived.by(() => {
		if (field.choices.length <= FEW) return field.choices;
		if (all) {
			const needle = search.trim().toLowerCase();
			return field.choices.filter((choice) => choice.name.toLowerCase().includes(needle));
		}
		return leading(field.choices, used, typeof value === 'string' ? [value] : []);
	});
	// A picked name not yet a choice shows as one, selected, until its row makes it one.
	const choices = $derived(
		field.type === 'choice' &&
			typeof value === 'string' &&
			value !== '' &&
			!field.choices.some((choice) => choice.name === value)
			? [...listed, { name: value, color: null }]
			: listed
	);

	function unfold(on: boolean): void {
		all = on;
		search = '';
	}

	const targets = $derived.by(() => {
		void app.version;
		return field.target === null
			? []
			: app.ws
					.rows(field.target)
					.map((row) => ({ value: row.id, label: app.ws.rowTitle(row.id) || row.id }));
	});

	// Searched and not there: the name typed is the one to add.
	const sought = $derived.by((): string => {
		const name = search.trim();
		const needle = name.toLowerCase();
		return field.choices.some((choice) => choice.name.toLowerCase() === needle) ? '' : name;
	});

	function add(typed: string = fresh): void {
		const name = typed.trim();
		adding = false;
		fresh = '';
		if (name === '') return;
		if (!field.choices.some((choice) => choice.name === name)) {
			applyWithUndo(
				updateRecord(app.ws, field.id, {
					choices: [...field.choices, nextChoice(field.choices, name)]
				}),
				words.choiceAdded(name)
			);
		}
		unfold(false);
		onpick(name);
	}

	function reveal(node: HTMLElement, on: boolean): { update(on: boolean): void } {
		const show = (now: boolean): void => {
			const strip = node.parentElement;
			if (!now || strip === null) return;
			const chip = node.getBoundingClientRect();
			const frame = strip.getBoundingClientRect();
			if (chip.left < frame.left) strip.scrollLeft -= frame.left - chip.left;
			else if (chip.right > frame.right) strip.scrollLeft += chip.right - frame.right;
		};
		show(on);
		// The web font widens the chips after the first layout.
		void document.fonts.ready.then(() => show(node.ariaPressed === 'true'));
		return { update: show };
	}
</script>

<div class="flex min-w-0 flex-col gap-1.5" data-enters>
	{#if onname}
		<ColumnName name={field.name} onclick={onname} />
	{:else}
		<span class="text-sm font-medium text-ink-3">{field.name}</span>
	{/if}
	{#if field.type === 'choice'}
		{#if all && field.choices.length > SEARCHED}
			<Input
				bind:value={search}
				placeholder={words.searchIn(field.name)}
				aria-label={words.searchIn(field.name)}
			/>
		{/if}
		<div
			class="flex hide-scrollbar gap-1 {all
				? 'flex-wrap'
				: 'max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 lg:flex-wrap'}"
		>
			{#each choices as choice (choice.name)}
				{@const on = value === choice.name}
				<button
					type="button"
					class="{chip} {on ? chipOn : chipOff}"
					aria-pressed={on}
					use:reveal={on}
					onclick={() => {
						unfold(false);
						if (!(on && keeps)) onpick(on ? null : choice.name);
					}}
				>
					<span class="size-mark rounded-box" style={swatch(choice.color)}></span>{choice.name}
				</button>
			{/each}
			{#if field.choices.length > FEW}
				<button
					type="button"
					class="{chip} {all ? chipOn : chipOff}"
					aria-expanded={all}
					onclick={() => unfold(!all)}
				>
					{common.more}
				</button>
			{/if}
			{#if adding}
				<form
					class="shrink-0"
					onsubmit={(event) => {
						event.preventDefault();
						add();
					}}
				>
					<!-- svelte-ignore a11y_autofocus -->
					<Input
						class="w-40"
						bind:value={fresh}
						placeholder={words.newChoice}
						aria-label={words.newChoice}
						autofocus
						onblur={() => add()}
					/>
				</form>
			{:else if owned && all && sought !== ''}
				<button type="button" class="{chip} {chipOff}" onclick={() => add(sought)}>
					<Icon name="plus" />
					{sought}
				</button>
			{:else if owned}
				<button type="button" class="{chip} {chipOff}" onclick={() => (adding = true)}>
					<Icon name="plus" />
					{words.new}
				</button>
			{/if}
		</div>
	{:else if field.type === 'link'}
		<Select
			aria-label={field.name}
			placeholder={field.name}
			options={[{ value: '', label: '' }, ...targets]}
			value={typeof value === 'string' ? value : ''}
			onchange={(picked) => onpick(picked || null)}
		/>
	{:else}
		<Input
			aria-label={field.name}
			placeholder={field.name}
			value={value ?? ''}
			oninput={(event) => onpick(event.currentTarget.value || null)}
		/>
	{/if}
</div>
