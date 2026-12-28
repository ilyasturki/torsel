<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { editText, formatValue, readValue } from '#lib/client/format.ts';
	import type { Condition, Op, Past } from '#lib/core/conditions.ts';
	import {
		OPS_OF,
		PAST_UNITS,
		RELATIVE_DAYS,
		arity,
		kindOf,
		pastOf,
		pastValue
	} from '#lib/core/conditions.ts';
	import { FormulaError, namesIn, scopeOf, toDisplay, toStored } from '#lib/core/formula.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { todayIso } from '#lib/core/values.ts';
	import { fields as fieldWords, formulaProblem, refusalText } from '#lib/i18n/fields.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import Input from '#lib/ui/Input.svelte';
	import ChipPicker from '#lib/ui/ChipPicker.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Select from '#lib/ui/Select.svelte';
	import { selectAll } from '#lib/ui/select-all.ts';

	import DateInput from './DateInput.svelte';
	import FormulaInput from './FormulaInput.svelte';
	import { MANY_VALUES, cellValues, startingCondition } from './rules.ts';

	let {
		tableId,
		condition,
		onchange,
		onremove,
		removeLabel = words.removeCondition,
		picking = false
	}: {
		tableId: string;
		condition: Condition;
		onchange: (next: Condition) => void;
		onremove?: () => void;
		removeLabel?: string;
		/** The filter panel: values are buttons to press where the column has few of them. */
		picking?: boolean;
	} = $props();

	const FORMULA = '';
	const EXACT = 'exact';
	const PAST = 'past';
	const LAST = 'last';
	const SPANS = Object.keys(words.spans) as (keyof typeof words.spans)[];

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});

	const field = $derived(
		condition.field === null ? undefined : fields.find((item) => item.id === condition.field)
	);
	const kind = $derived(field === undefined ? null : kindOf(field));
	const shape = $derived(arity(condition.op));

	const fieldOptions = $derived([
		...fields.map((item) => ({ value: item.id, label: item.name, icon: fieldIcon(item.type) })),
		{ value: FORMULA, label: words.customFormula, icon: 'formula' as const }
	]);

	const values = $derived(
		condition.value === undefined
			? []
			: Array.isArray(condition.value)
				? condition.value
				: [condition.value]
	);

	/** Picked from a list the column defines, not from what its cells hold. */
	const listed = $derived(kind === 'choice' || kind === 'choices' || kind === 'link');
	const typedKind = $derived(kind === 'text' || kind === 'number' || kind === 'mixed');
	const spanned = $derived(
		picking &&
			kind === 'date' &&
			condition.op === 'is' &&
			(condition.value === undefined || (SPANS as unknown[]).includes(condition.value))
	);
	const held = $derived.by(() => {
		void app.version;
		return picking && typedKind && field !== undefined
			? cellValues(app.ws, field, app.computed(tableId))
			: [];
	});
	const picks = $derived(
		picking &&
			(spanned ||
				(listed && arity(condition.op) === 'list') ||
				(typedKind &&
					(condition.op === 'any-of' || (condition.op === 'is' && held.length <= MANY_VALUES))))
	);

	const shownOp = $derived(
		spanned ? LAST : typedKind && condition.op === 'any-of' ? 'is' : condition.op
	);

	const opOptions = $derived.by(() => {
		if (kind === null) return [];
		const known: readonly Op[] = picking && typedKind ? firstIs(OPS_OF[kind]) : OPS_OF[kind];
		const all = [
			...known,
			...(known.includes(shownOp as Op) || shownOp === LAST ? [] : [shownOp as Op])
		];
		const named = all.map((op) => ({
			value: op as Op | typeof LAST,
			label:
				picking && op === 'any-of'
					? words.ops.is
					: picking && op === 'none-of'
						? words.ops['is-not']
						: words.ops[op]
		}));
		return picking && kind === 'date'
			? [{ value: LAST as Op | typeof LAST, label: words.lastDays }, ...named]
			: named;
	});

	function firstIs(ops: readonly Op[]): Op[] {
		return ['is', ...ops.filter((op) => op !== 'is')];
	}

	function pickField(id: string): void {
		if (id === FORMULA) {
			onchange({ field: null, op: 'formula', value: '' });
			return;
		}
		const next = fields.find((item) => item.id === id);
		if (next === undefined) return;
		onchange(
			picking
				? startingCondition(app.ws, next, app.computed(tableId))
				: { field: id, op: OPS_OF[kindOf(next)][0] }
		);
	}

	function pickOp(op: Op | typeof LAST): void {
		if (op === LAST) {
			onchange({ field: condition.field, op: 'is' });
			return;
		}
		if (op === shownOp) return;
		if (spanned && op === 'is') {
			onchange({ field: condition.field, op, value: 'today' });
			return;
		}
		const keeps = arity(op) === shape && op !== 'formula';
		onchange(keeps ? { ...condition, op } : { field: condition.field, op });
	}

	function setValue(value: Value | undefined): void {
		onchange(
			value === undefined ? { field: condition.field, op: condition.op } : { ...condition, value }
		);
	}

	function textOf(at: number): string {
		const value = values[at];
		if (value === undefined || value === null) return '';
		if (kind === 'number' && typeof value === 'number' && field !== undefined)
			return editText(field, value);
		return String(value);
	}

	function typed(at: number, text: string): void {
		let value: Value = text;
		if (kind === 'number' && field !== undefined) {
			const read = readValue(field, text);
			if (typeof read !== 'number' && text.trim() !== '') return;
			value = typeof read === 'number' ? read : '';
		}
		if (shape === 'two') {
			const both = [values[0] ?? '', values[1] ?? ''] as Value[];
			both[at] = value;
			setValue(both);
		} else setValue(value === '' ? undefined : value);
	}

	const listOptions = $derived.by(() => {
		if (field === undefined) return [];
		if (kind === 'link') {
			void app.version;
			return app.ws
				.rows(field.target ?? '')
				.map((row) => ({ name: app.ws.rowTitle(row.id), color: null, id: row.id }));
		}
		return field.choices.map((choice) => ({ ...choice, id: choice.name }));
	});

	const listValue = $derived(
		values.map((id) => listOptions.find((option) => option.id === id)?.name ?? String(id))
	);

	function pickList(names: string[]): void {
		const ids = names.map((name) => listOptions.find((option) => option.name === name)?.id ?? name);
		setValue(ids.length === 0 ? undefined : ids);
	}

	const dayOptions = $derived([
		...RELATIVE_DAYS.map((day) => ({ value: day, label: words.days[day] })),
		{ value: PAST, label: words.pastOption },
		{ value: EXACT, label: words.exactDate }
	]);

	function dayChoice(at: number): string {
		const value = values[at];
		if (typeof value !== 'string') return '';
		if (pastOf(value) !== null) return PAST;
		return (RELATIVE_DAYS as readonly string[]).includes(value) ? value : EXACT;
	}

	function pickDay(at: number, choice: string): void {
		if (choice === PAST) {
			// The panel shows 7 days as one of its chips, which has no count to type.
			const start: Past = picking ? { count: 2, unit: 'weeks' } : { count: 7, unit: 'days' };
			if (dayChoice(at) !== PAST) setDay(at, pastValue(start));
		} else setDay(at, choice === EXACT ? todayIso() : choice);
	}

	function typePast(at: number, past: Past, input: HTMLInputElement): void {
		const count = Number(input.value);
		if (Number.isInteger(count) && count >= 1 && count <= 9999) {
			setDay(at, pastValue({ ...past, count }));
		} else input.value = String(past.count);
	}

	function setDay(at: number, value: Value | undefined): void {
		if (typeof value !== 'string' || value === '') return;
		if (shape === 'two') {
			const both = [values[0] ?? value, values[1] ?? value] as Value[];
			both[at] = value;
			setValue(both);
		} else setValue(value);
	}

	const base = $derived(app.ws.table(tableId)?.space ?? '');
	let formula = $state('');
	let shownFormula = $state<string | null>(null);

	$effect(() => {
		const stored = condition.op === 'formula' ? String(condition.value ?? '') : '';
		if (stored !== shownFormula) {
			shownFormula = stored;
			formula = stored === '' ? '' : toDisplay(stored, namesIn(app.ws, base));
		}
	});

	let problem = $state('');

	function settleFormula(): void {
		let stored: string;
		try {
			stored = toStored(formula, scopeOf(app.ws, tableId));
		} catch (error) {
			problem = error instanceof FormulaError ? formulaProblem(fieldWords, error) : String(error);
			return;
		}
		const refused = app.checkFormula(tableId, stored);
		problem = refused === null ? '' : refusalText(fieldWords, refused);
		if (refused !== null) return;
		if (stored !== shownFormula) {
			shownFormula = stored;
			setValue(stored);
		}
	}

	const dateField: Pick<FieldDef, 'type'> = { type: 'date' };

	const choices = $derived.by((): { value: string | number; label: string }[] => {
		if (!picks || field === undefined) return [];
		if (spanned) return SPANS.map((span) => ({ value: span, label: words.spans[span] }));
		if (listed) return listOptions.map((option) => ({ value: option.id, label: option.name }));
		const all = [...held, ...(values as (string | number)[]).filter((v) => !held.includes(v))];
		return all.map((value) => ({
			value,
			label: typeof value === 'number' ? editedNumber(value) : value
		}));
	});

	const editedNumber = (value: number): string =>
		field === undefined ? String(value) : formatValue(field, value);

	const cap = $derived(wide.current ? 7 : 4);
	let unfolded = $state(false);
	const folded = $derived(!unfolded && choices.length > cap + 1);
	const chips = $derived(
		folded
			? [
					...choices.filter((choice) => values.includes(choice.value)),
					...choices.filter((choice) => !values.includes(choice.value))
				].slice(0, cap)
			: choices
	);

	function press(value: string | number): void {
		const on = values.includes(value);
		if (spanned) {
			setValue(on ? undefined : value);
			return;
		}
		const next = on ? values.filter((item) => item !== value) : [...values, value];
		const op = typedKind ? (next.length > 1 ? 'any-of' : 'is') : condition.op;
		onchange(
			next.length === 0
				? { field: condition.field, op }
				: { field: condition.field, op, value: (op === 'is' ? next[0] : next) as Value }
		);
	}
</script>

<div
	class="flex items-start {picking
		? 'flex-wrap gap-1'
		: 'gap-2 max-sm:flex-wrap max-sm:rounded-box max-sm:bg-tint max-sm:p-2'}"
	data-condition
>
	<Select
		class={picking ? 'min-w-0 flex-1' : 'w-36 shrink-0 max-sm:min-w-0 max-sm:flex-1'}
		aria-label={words.field}
		options={fieldOptions}
		value={condition.op === 'formula' ? FORMULA : (condition.field ?? '')}
		onchange={pickField}
	/>
	{#if condition.op !== 'formula'}
		<Select
			class={picking ? 'min-w-0 flex-1' : 'w-48 shrink-0 max-sm:min-w-0 max-sm:flex-1'}
			aria-label={words.operator}
			options={opOptions}
			value={shownOp}
			onchange={pickOp}
		/>
	{/if}
	<div
		class="flex min-w-0 flex-1 gap-2 {picking
			? 'order-last mt-1 basis-full empty:hidden'
			: 'max-sm:order-last max-sm:basis-full'}"
	>
		{#if picks}
			<div
				class="flex min-w-0 flex-wrap gap-1 {unfolded ? 'max-h-50 overflow-y-auto' : ''}"
				role="group"
				aria-label={words.value}
			>
				{#each chips as choice (choice.value)}
					{@const on = values.includes(choice.value)}
					<Button
						class="max-w-full px-3 aria-pressed:bg-fill aria-pressed:text-on-fill aria-pressed:hover:bg-fill"
						aria-pressed={on}
						onclick={() => press(choice.value)}
					>
						<span class="truncate">{choice.label}</span>
					</Button>
				{/each}
				{#if folded}
					<Button variant="ghost" onclick={() => (unfolded = true)}>
						{words.otherValues(choices.length - cap)}
					</Button>
				{/if}
			</div>
		{:else if condition.op === 'formula'}
			<div class="min-w-0 flex-1">
				<FormulaInput
					bind:value={formula}
					{problem}
					{tableId}
					fieldId={null}
					label={words.customFormula}
					placeholder={words.customFormula}
					onblur={settleFormula}
					onkeydown={(event) => {
						if (event.key === 'Enter' && !event.shiftKey) {
							event.preventDefault();
							settleFormula();
						}
					}}
				/>
			</div>
		{:else if shape === 'list'}
			<div class="min-w-0 flex-1">
				<ChipPicker
					label={field?.name ?? words.value}
					options={listOptions}
					value={listValue}
					onchange={pickList}
				/>
			</div>
		{:else if shape !== 'none' && kind === 'date'}
			<div class="flex min-w-0 flex-1 flex-col gap-2">
				{#each shape === 'two' ? [0, 1] : [0] as at (at)}
					{@const past = pastOf(values[at])}
					<div class="flex min-w-0 flex-col gap-2">
						<Select
							class="w-full"
							aria-label={shape === 'two' ? (at === 0 ? words.from : words.to) : words.value}
							placeholder={words.value}
							options={dayOptions}
							value={dayChoice(at)}
							onchange={(choice) => pickDay(at, choice)}
						/>
						{#if dayChoice(at) === EXACT}
							<div class="min-w-0">
								<DateInput
									field={dateField}
									label={words.exactDate}
									bind:value={() => values[at] ?? null, (value) => setDay(at, value)}
								/>
							</div>
						{:else if past !== null}
							<div class="flex min-w-0 gap-2">
								<div class="w-20 shrink-0">
									<Input
										aria-label={words.pastCount}
										inputmode="numeric"
										value={past.count}
										onchange={(event) => typePast(at, past, event.currentTarget)}
									/>
								</div>
								<Select
									class="min-w-0 flex-1"
									aria-label={words.pastUnit}
									options={PAST_UNITS.map((unit) => ({
										value: unit,
										label: words.pastUnits[unit]
									}))}
									value={past.unit}
									onchange={(unit) =>
										setDay(at, pastValue({ ...past, unit: unit as Past['unit'] }))}
								/>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{:else if shape !== 'none'}
			{#each shape === 'two' ? [0, 1] : [0] as at (at)}
				<Input
					class="min-w-0 flex-1"
					aria-label={shape === 'two' ? (at === 0 ? words.from : words.to) : words.value}
					placeholder={shape === 'two' ? (at === 0 ? words.from : words.to) : words.value}
					inputmode={kind === 'number' ? 'decimal' : undefined}
					value={textOf(at)}
					{@attach kind === 'number' && selectAll}
					onchange={(event) => typed(at, event.currentTarget.value)}
				/>
			{/each}
		{/if}
	</div>
	{#if onremove !== undefined}
		<IconButton icon="x" label={removeLabel} onclick={onremove} />
	{/if}
</div>
