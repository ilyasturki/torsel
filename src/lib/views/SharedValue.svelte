<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { currencyName, otherCurrency, readValue } from '#lib/client/format.ts';
	import { choiceChanges } from '#lib/client/picked.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { updateRow } from '#lib/core/actions.ts';
	import type { FieldDef, Rec, Value } from '#lib/core/model.ts';
	import { isContact, isDated, isNumeric } from '#lib/core/model.ts';
	import { coerce, currencyOf } from '#lib/core/values.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import Button from '#lib/ui/Button.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Popover from '#lib/ui/Popover.svelte';

	import FieldInput from './FieldInput.svelte';
	import { invalidText } from './invalid.ts';

	let {
		anchor,
		field,
		value,
		rows,
		onshow,
		onclose
	}: {
		anchor: HTMLElement;
		field: FieldDef;
		value: Value;
		/** Every row that says this value, those a filter hides included. */
		rows: Rec[];
		onshow: () => void;
		onclose: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let next = $state<Value>(value);
	let typed = $state<string | null>(null);

	const same = $derived(JSON.stringify(next) === JSON.stringify(value));

	function refusal(): string | null {
		const text = typed?.trim() ?? '';
		if (text === '') return null;
		if (field.type === 'currency' && otherCurrency(text, currencyOf(field)))
			return words.otherCurrency(currencyName(currencyOf(field)));
		const reads = isContact(field.type)
			? coerce(field, text) !== null
			: (!isNumeric(field.type) && !isDated(field.type)) || readValue(field, text) !== undefined;
		return reads ? null : invalidText(field, text);
	}

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		const wrong = refusal();
		if (wrong !== null) {
			showToast(wrong);
			return;
		}
		if (!same) {
			applyWithUndo(
				[
					...choiceChanges(app.ws, { [field.id]: next }),
					...rows.flatMap((row) => updateRow(app.ws, row.id, { [field.id]: next }))
				],
				words.sharedChanged(field.name, rows.length)
			);
		}
		onclose();
	}
</script>

<Popover
	bind:open={() => true, (open) => !open && onclose()}
	{anchor}
	align="start"
	aria-label={field.name}
	class="w-80 max-w-[calc(100vw-1rem)] p-3"
>
	<form class="flex flex-col gap-3" onsubmit={submit}>
		<label for="shared-value" class="text-sm text-ink-3">{field.name}</label>
		<div
			class="min-w-0"
			oninput={(event) => {
				if (
					event.target instanceof HTMLInputElement ||
					event.target instanceof HTMLTextAreaElement
				) {
					typed = event.target.value;
				}
			}}
		>
			<FieldInput id="shared-value" {field} bind:value={() => next, (to) => (next = to ?? null)} />
		</div>
		<div class="flex items-center justify-between gap-2">
			{#if wide.current}
				<Button variant="ghost" onclick={onshow}>{words.asColumn}</Button>
			{/if}
			<Button variant="primary" type="submit" class="ml-auto">
				{words.changeRows(rows.length)}
			</Button>
		</div>
	</form>
</Popover>
