<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import type { Condition } from '#lib/core/conditions.ts';
	import { OPS_OF, hasValue, kindOf } from '#lib/core/conditions.ts';
	import { rules as words } from '#lib/i18n/rules.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	import ConditionRow from './ConditionRow.svelte';
	import { drafts } from './drafts.svelte.ts';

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

	function add(): void {
		const field = app.ws.fields(tableId)[0];
		if (field === undefined) return;
		editing.set([...editing.rows, { field: field.id, op: OPS_OF[kindOf(field)][0] }]);
	}
</script>

<div class="flex flex-col gap-2">
	{#each editing.rows as condition, at (at)}
		<ConditionRow
			{tableId}
			{condition}
			onchange={(next) => editing.set(editing.rows.with(at, next))}
			onremove={() => editing.set(editing.rows.toSpliced(at, 1))}
		/>
	{/each}
	<Button variant="ghost" class="self-start" onclick={add}>
		<Icon name="plus" />{words.addCondition}
	</Button>
</div>
