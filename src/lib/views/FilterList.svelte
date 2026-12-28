<script lang="ts">
	import { untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { lastFiltered, visitFilter } from '#lib/client/place.ts';
	import type { Condition } from '#lib/core/conditions.ts';
	import { hasValue } from '#lib/core/conditions.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import ConditionRow from './ConditionRow.svelte';
	import { drafts } from './drafts.svelte.ts';
	import { readyField, startingCondition } from './rules.ts';

	let {
		tableId,
		filters,
		onchange
	}: { tableId: string; filters: Condition[]; onchange: (next: Condition[]) => void } = $props();

	const editing = drafts(
		() => filters,
		hasValue,
		(next) => onchange(next)
	);

	const ready = untrack(() => {
		const computed = app.computed(tableId);
		const field = readyField(app.ws, tableId, computed, lastFiltered(tableId));
		return field && startingCondition(app.ws, field, computed);
	});
	const lines = $derived(
		editing.rows.length > 0 ? editing.rows : ready === undefined ? [] : [ready]
	);

	function set(at: number, next: Condition): void {
		if (next.field !== null && hasValue(next)) visitFilter(tableId, next.field);
		editing.set(lines.with(at, next));
	}

	function add(): void {
		const fields = app.ws.fields(tableId);
		const field = fields.find((item) => !lines.some((line) => line.field === item.id)) ?? fields[0];
		if (field === undefined) return;
		editing.set([...lines, startingCondition(app.ws, field, app.computed(tableId))]);
	}
</script>

<div class="flex flex-col gap-3">
	<h3 class="text-sm font-medium text-ink-3">{words.keepRows}</h3>
	{#each lines as condition, at (at)}
		<ConditionRow
			{tableId}
			{condition}
			picking
			onchange={(next) => set(at, next)}
			onremove={at > 0 || (editing.rows.length > 0 && hasValue(condition))
				? () => editing.set(editing.rows.toSpliced(at, 1))
				: undefined}
		/>
	{/each}
	{#if filters.length > 0}
		<Button variant="ghost" class="-my-1 self-start" onclick={add}>
			<Icon name="plus" />{words.otherCondition}
		</Button>
	{/if}
</div>
