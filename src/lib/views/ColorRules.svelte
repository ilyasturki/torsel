<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { ColorRule } from '#lib/core/conditions.ts';
	import { OPS_OF, hasValue, kindOf } from '#lib/core/conditions.ts';
	import { hasChoices } from '#lib/core/model.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { DATA_COLORS, isDataColor, scaleStep, swatch } from '#lib/ui/colors.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { focus } from '#lib/ui/styles.ts';

	import ConditionRow from './ConditionRow.svelte';
	import { drafts } from './drafts.svelte.ts';

	function shifted<T>(list: readonly T[], at: number, by: number): T[] {
		const to = at + by;
		if (to < 0 || to >= list.length) return [...list];
		const next = [...list];
		[next[at], next[to]] = [next[to], next[at]];
		return next;
	}

	let {
		tableId,
		rules,
		onchange
	}: { tableId: string; rules: ColorRule[]; onchange: (next: ColorRule[]) => void } = $props();

	const editing = drafts(
		() => rules,
		(rule) => !('when' in rule) || hasValue(rule.when),
		(next) => onchange(next)
	);

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});
	const choiceFields = $derived(fields.filter((field) => hasChoices(field.type)));
	const numberFields = $derived(fields.filter((field) => kindOf(field) === 'number'));

	const matchAt = $derived(editing.rows.findIndex((rule) => 'choices' in rule));

	function cycle(color: string): string {
		const at = isDataColor(color) ? DATA_COLORS.indexOf(color) : 0;
		return DATA_COLORS[(at + 1) % DATA_COLORS.length];
	}

	function recolor(at: number): void {
		const rule = editing.rows[at];
		if ('choices' in rule) return;
		editing.set(editing.rows.with(at, { ...rule, color: cycle(rule.color) }));
	}

	function toggleMatch(): void {
		if (matchAt !== -1) editing.set(editing.rows.toSpliced(matchAt, 1));
		else if (choiceFields[0] !== undefined)
			editing.set([...editing.rows, { choices: choiceFields[0].id }]);
	}

	function addRule(): void {
		const field = fields[0];
		if (field === undefined) return;
		editing.set([
			...editing.rows,
			{ when: { field: field.id, op: OPS_OF[kindOf(field)][0] }, color: 'red' }
		]);
	}

	function addScale(): void {
		const field = numberFields[0];
		if (field !== undefined) editing.set([...editing.rows, { scale: field.id, color: 'green' }]);
	}

	const fieldOptions = (list: typeof fields) =>
		list.map((field) => ({ value: field.id, label: field.name }));
</script>

{#snippet moveUp(at: number)}
	{#if editing.rows.length > 1}
		<IconButton
			icon="arrow-up"
			label={words.moveUp}
			class="{at === 0 ? 'invisible' : ''} {'when' in editing.rows[at] ? 'max-sm:mt-2' : ''}"
			onclick={() => editing.set(shifted(editing.rows, at, -1))}
		/>
	{/if}
{/snippet}

{#snippet colorButton(at: number, color: string, scale: boolean)}
	<button
		type="button"
		class="flex size-control shrink-0 items-center {scale
			? ''
			: 'max-sm:mt-2'} justify-center rounded-box hover:bg-tint {focus}"
		aria-label={words.colorNames[isDataColor(color) ? color : 'gray']}
		onclick={() => recolor(at)}
	>
		{#if scale}
			<span class="flex h-mark overflow-hidden rounded-box">
				{#each [1, 3, 5] as step (step)}
					<span class="h-full w-1.5" style={scaleStep(color, step)}></span>
				{/each}
			</span>
		{:else}
			<span class="size-mark rounded-box" style={swatch(color)}></span>
		{/if}
	</button>
{/snippet}

<div class="flex flex-col gap-2">
	{#if choiceFields.length > 0}
		<label class="flex min-h-control items-center gap-2">
			<Checkbox checked={matchAt !== -1} onchange={toggleMatch} />
			<span class="flex-1">{words.matchChoices}</span>
			{#if matchAt !== -1 && choiceFields.length > 1}
				<Select
					class="w-40"
					aria-label={words.matchChoices}
					options={fieldOptions(choiceFields)}
					value={(editing.rows[matchAt] as { choices: string }).choices}
					onchange={(field) => editing.set(editing.rows.with(matchAt, { choices: field }))}
				/>
			{/if}
		</label>
	{/if}
	{#each editing.rows as rule, at (at)}
		{#if 'when' in rule}
			<div class="flex items-start gap-1">
				{@render moveUp(at)}
				{@render colorButton(at, rule.color, false)}
				<div class="min-w-0 flex-1">
					<ConditionRow
						{tableId}
						condition={rule.when}
						removeLabel={words.removeRule}
						onchange={(when) => editing.set(editing.rows.with(at, { ...rule, when }))}
						onremove={() => editing.set(editing.rows.toSpliced(at, 1))}
					/>
				</div>
			</div>
		{:else if 'scale' in rule}
			<div class="flex items-center gap-1">
				{@render moveUp(at)}
				{@render colorButton(at, rule.color, true)}
				<Select
					class="w-40 max-sm:flex-1"
					aria-label={words.scale}
					options={fieldOptions(numberFields)}
					value={rule.scale}
					onchange={(field) => editing.set(editing.rows.with(at, { ...rule, scale: field }))}
				/>
				<span class="flex-1 truncate px-2 text-ink-3 max-sm:hidden">{words.scale}</span>
				<IconButton
					icon="x"
					label={words.removeRule}
					onclick={() => editing.set(editing.rows.toSpliced(at, 1))}
				/>
			</div>
		{/if}
	{/each}
	<div class="flex flex-wrap gap-1">
		<Button variant="ghost" onclick={addRule}><Icon name="plus" />{words.addRule}</Button>
		{#if numberFields.length > 0}
			<Button variant="ghost" onclick={addScale}><Icon name="plus" />{words.scale}</Button>
		{/if}
	</div>
</div>
