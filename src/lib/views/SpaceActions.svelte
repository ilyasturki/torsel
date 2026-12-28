<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { formatNumber } from '#lib/client/format.ts';
	import { addSpace, moveSpace, NEW_SPACE, typing } from '#lib/client/space.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { deleteRecords, updateRecord } from '#lib/core/actions.ts';
	import type { BaseDef } from '#lib/core/model.ts';
	import { fieldsReading } from '#lib/core/sql.ts';
	import { assistant as said } from '#lib/i18n/assistant.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	import NameSheet from './NameSheet.svelte';

	let {
		space,
		open = $bindable(false),
		anchor = null,
		across = false
	}: {
		space: string | null;
		open?: boolean;
		anchor?: HTMLElement | null;
		/** The spaces stand side by side here, as tabs that take a name in place. */
		across?: boolean;
	} = $props();

	let creating = $state(false);
	let renaming = $state<BaseDef | null>(null);
	let deleting = $state<BaseDef | null>(null);

	const spaces = $derived.by(() => {
		void app.version;
		return app.ws.bases();
	});
	const at = $derived(spaces.findIndex((other) => other.id === space));
	const shown = $derived(spaces.at(at));
	const doomed = $derived.by(() => {
		void app.version;
		const found = spaces.find((other) => other.id === deleting?.id);
		return (
			found && {
				...found,
				tables: app.ws.tables(found.id).length,
				read: fieldsReading(app.ws, found.id)
			}
		);
	});

	const actions = $derived.by((): Action[] => {
		if (at < 0) return [];
		const one = spaces[at];
		const shift = (by: number, label: string, icon: Action['icon']): Action => ({
			label,
			icon,
			disabled: spaces[at + by] === undefined,
			act: () => moveSpace(one.id, by)
		});
		return [
			{
				label: common.rename,
				icon: 'pencil',
				types: across,
				act: () => (across ? (typing.space = one.id) : (renaming = one))
			},
			across ? shift(-1, words.moveLeft, 'arrow-left') : shift(-1, words.moveUp, 'arrow-up'),
			across ? shift(1, words.moveRight, 'arrow-right') : shift(1, words.moveDown, 'arrow-down'),
			{
				label: common.delete,
				icon: 'trash',
				disabled: spaces.length < 2,
				// Undo brings back all a space held; only what reads it from outside breaks meanwhile.
				act: () => {
					if (fieldsReading(app.ws, one.id) > 0) deleting = one;
					else remove(one);
				}
			},
			{
				label: words.newSpace,
				icon: 'plus',
				apart: true,
				types: across,
				act: () => (across ? (typing.space = NEW_SPACE) : (creating = true))
			}
		];
	});

	function remove(doomed: BaseDef): void {
		const label = said.deleteBase(doomed.name);
		const group = app.apply(deleteRecords(app.ws, [doomed.id]), label);
		showToast(label, group?.id ?? null);
		deleting = null;
	}
</script>

<Actions bind:open {anchor} title={shown?.name ?? ''} {actions} />

<NameSheet
	bind:open={creating}
	title={words.newSpace}
	placeholder={words.spacePlaceholder}
	onsave={addSpace}
/>
<NameSheet
	open={renaming !== null}
	onclose={() => (renaming = null)}
	title={words.renameSpace}
	initial={renaming?.name ?? ''}
	action={common.rename}
	onsave={(name) => {
		if (renaming !== null)
			applyWithUndo(
				updateRecord(app.ws, renaming.id, { name }),
				said.renameBase(renaming.name, name)
			);
	}}
/>

{#if doomed !== undefined}
	<Dialog
		bind:open={() => true, () => (deleting = null)}
		title={words.deleteSpaceTitle(doomed.name)}
		readFirst
	>
		<p class="text-ink-3">{words.deleteSpaceBody(doomed.tables, formatNumber(doomed.tables))}</p>
		{#if doomed.read > 0}
			<p class="text-ink-3">{words.deleteSpaceRead(doomed.read, formatNumber(doomed.read))}</p>
		{/if}

		{#snippet footer()}
			<div class="flex-1"></div>
			<Button variant="ghost" onclick={() => (deleting = null)}>{common.cancel}</Button>
			<Button variant="primary" onclick={() => remove(doomed)}>{common.delete}</Button>
		{/snippet}
	</Dialog>
{/if}
