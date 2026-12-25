<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { formatValue } from '#lib/client/format.ts';
	import { pastNames } from '#lib/client/lookup.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import type { ImageRef } from '#lib/core/images.ts';
	import type { Found } from '#lib/core/lookup.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { isContact, isNumeric } from '#lib/core/model.ts';
	import { isAddress, ratingScale } from '#lib/core/values.ts';
	import { fields as words } from '#lib/i18n/fields.ts';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Input from '#lib/ui/Input.svelte';
	import ChipPicker from '#lib/ui/ChipPicker.svelte';
	import { nextChoice } from '#lib/ui/colors.ts';
	import Rating from '#lib/ui/Rating.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Textarea from '#lib/ui/Textarea.svelte';
	import { touchArea } from '#lib/ui/styles.ts';

	import AddressLink from './AddressLink.svelte';
	import { typedIn } from './cell-limit.ts';
	import AmountInput from './AmountInput.svelte';
	import ContactInput from './ContactInput.svelte';
	import DateInput from './DateInput.svelte';
	import DurationInput from './DurationInput.svelte';
	import ImageInput from './ImageInput.svelte';
	import { insertStamp } from './stamp.ts';
	import Suggest from './Suggest.svelte';

	let {
		field,
		value = $bindable(),
		computed = null,
		id,
		used,
		quiet = false,
		onimages,
		onfound
	}: {
		field: FieldDef;
		value?: Value;
		computed?: Value;
		id?: string;
		/** A multi-choice's values, the most used first: given, only the leading ones show. */
		used?: string[];
		/** Empty, it shows nothing: its label stands beside it. */
		quiet?: boolean;
		onimages?: (added: ImageRef[], shown: boolean) => void;
		/** Given where a picked outside suggestion fills the row; without it the box suggests nothing. */
		onfound?: (found: Found) => void;
	} = $props();

	const owned = $derived.by(() => {
		void app.version;
		return app.owns(field.table);
	});

	const targets = $derived.by(() => {
		void app.version;
		if (field.type !== 'link' || field.target === null) {
			return [];
		}
		return app.ws
			.rows(field.target)
			.map((row) => ({ id: row.id, title: app.ws.rowTitle(row.id) || row.id }))
			.sort((a, b) => a.title.localeCompare(b.title));
	});

	function type(input: HTMLInputElement | HTMLTextAreaElement): void {
		value = typedIn(input, typeof value === 'string' ? value : '') || null;
	}

	const choices = $derived.by(() => {
		const named = (Array.isArray(value) ? value : [value]).filter(
			(name) => typeof name === 'string' && name !== ''
		) as string[];
		const unknown = named.filter((name) => !field.choices.some((choice) => choice.name === name));
		return [...field.choices, ...unknown.map((name) => ({ name, color: null }))];
	});

	const hint = $derived(quiet ? undefined : field.name);

	function addChoice(name: string): void {
		app.apply(
			updateRecord(app.ws, field.id, {
				choices: [...field.choices, nextChoice(field.choices, name)]
			}),
			words.choiceAdded(name)
		);
	}
</script>

{#if field.type === 'rating'}
	<Rating
		{id}
		label={field.name}
		{...ratingScale(field)}
		value={typeof value === 'number' ? value : null}
		onchange={(next) => (value = next)}
	/>
{:else if field.type === 'duration'}
	<DurationInput {id} {field} label={field.name} bind:value />
{:else if isNumeric(field.type)}
	<AmountInput {id} {field} bind:value placeholder={hint} />
{:else if field.type === 'date' || field.type === 'datetime'}
	<DateInput {id} {field} label={field.name} {quiet} bind:value />
{:else if field.type === 'choice'}
	<Select
		{id}
		options={[
			{ value: '', label: '' },
			...choices.map((choice) => ({
				value: choice.name,
				label: choice.name,
				color: choice.color ?? null
			}))
		]}
		value={typeof value === 'string' ? value : ''}
		placeholder={hint}
		onchange={(picked) => (value = picked || null)}
	/>
{:else if field.type === 'choices'}
	<ChipPicker
		{id}
		label={field.name}
		options={choices}
		value={Array.isArray(value) ? value.filter((name) => typeof name === 'string') : []}
		onchange={(names) => (value = names.length === 0 ? null : names)}
		oncreate={owned ? addChoice : undefined}
		{used}
	/>
{:else if field.type === 'check'}
	<Checkbox {id} checked={value === true} onchange={() => (value = value !== true)} />
{:else if field.type === 'link'}
	<Select
		{id}
		options={[
			{ value: '', label: '' },
			...targets.map((target) => ({ value: target.id, label: target.title }))
		]}
		value={typeof value === 'string' ? value : ''}
		placeholder={hint}
		onchange={(picked) => (value = picked || null)}
	/>
{:else if field.type === 'image'}
	<ImageInput {id} {field} bind:value onadd={onimages} />
{:else if field.type === 'formula'}
	<p class="flex h-control items-center px-2 text-ink-3">
		{#if isAddress(computed)}
			<AddressLink href={computed} class={touchArea} />
		{:else}
			{formatValue(field, computed ?? null)}
		{/if}
	</p>
{:else if field.type === 'longtext'}
	<div class="flex min-w-0 items-start gap-1">
		<Textarea
			{id}
			rows={3}
			class="min-w-0 flex-1"
			maxRows={12}
			placeholder={hint}
			value={typeof value === 'string' ? value : ''}
			oninput={(event) => type(event.currentTarget)}
			onkeydown={(event) => insertStamp(event, field)}
		/>
		{@render opener()}
	</div>
{:else if isContact(field.type)}
	<ContactInput
		{id}
		field={{ ...field, type: field.type as 'url' | 'email' | 'phone' }}
		bind:value
		placeholder={hint}
	/>
{:else if field.lookup !== null && onfound !== undefined}
	{@const text = typeof value === 'string' ? value : ''}
	<Suggest
		{id}
		{field}
		label={field.name}
		placeholder={hint}
		{text}
		sources={pastNames(field, text)}
		oninput={(_, box) => type(box)}
		onpick={({ key, found }) => {
			value = found?.title ?? key;
			if (found !== undefined) onfound(found);
		}}
		onkeydown={(event) => insertStamp(event, field)}
	/>
{:else}
	<div class="flex min-w-0 items-center gap-1">
		<Input
			class="flex-1"
			{id}
			placeholder={hint}
			value={typeof value === 'string' ? value : ''}
			oninput={(event) => type(event.currentTarget)}
			onkeydown={(event) => insertStamp(event, field)}
		/>
		{@render opener()}
	</div>
{/if}

{#snippet opener()}
	{#if isAddress(value)}
		<AddressLink href={value} class="inline-flex h-control shrink-0 items-center px-2" />
	{/if}
{/snippet}
