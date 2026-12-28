<script lang="ts" module>
	export type ColumnAction =
		| 'rename'
		| 'formula'
		| 'insert-left'
		| 'insert-right'
		| 'hide'
		| 'colors'
		| 'find'
		| 'duplicate'
		| 'settings'
		| 'fill'
		| 'delete';
</script>

<script lang="ts">
	import { canFill } from '#lib/core/autofill.ts';
	import type { Total } from '#lib/core/conditions.ts';
	import { totalsFor } from '#lib/core/conditions.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import Input from '#lib/ui/Input.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { common } from '#lib/i18n/common.ts';
	import { assistant as assistantWords } from '#lib/i18n/assistant.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import type { IconName } from '#lib/ui/Icon.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import MenuSeparator from '#lib/ui/MenuSeparator.svelte';
	import MenuSub from '#lib/ui/MenuSub.svelte';
	import { keys } from '#lib/ui/keys.ts';

	let {
		open = $bindable(false),
		anchor,
		field,
		sorted,
		hidden,
		owned,
		onshow,
		addable,
		filter,
		total,
		ontotal,
		grouped,
		ongroup,
		onsort,
		onaddsort,
		onfilter,
		onaction,
		onCloseAutoFocus
	}: {
		open?: boolean;
		anchor: HTMLElement | null;
		field: FieldDef | undefined;
		sorted: 'asc' | 'desc' | null;
		hidden: FieldDef[];
		/** The table is the account's own: its fields can change. */
		owned: boolean;
		onshow: (ids: string[]) => void;
		// The view sorts on other fields, which this one can follow.
		addable: boolean;
		filter: string;
		total: Total | null;
		ontotal: (total: Total | null) => void;
		// The view groups by this field.
		grouped: boolean;
		ongroup: (group: boolean) => void;
		onsort: (dir: 'asc' | 'desc' | null) => void;
		onaddsort: () => void;
		onfilter: (text: string) => void;
		onaction: (action: ColumnAction) => void;
		onCloseAutoFocus?: (event: Event) => void;
	} = $props();

	type Entry = { action: ColumnAction; label: string; icon: IconName; shortcut?: string };

	// What a column is done to now and then, one level under the rest.
	const rare = $derived.by((): Entry[] => [
		...(owned ? shaping : []),
		{ action: 'find', label: words.findReplace, icon: 'search', shortcut: keys('mod', 'h') }
	]);

	const shaping = $derived.by((): Entry[] => [
		...(field?.type === 'formula'
			? [{ action: 'formula', label: words.editFormula, icon: 'formula' } as const]
			: []),
		{ action: 'insert-left', label: words.insertLeft, icon: 'arrow-left' },
		{ action: 'insert-right', label: words.insertRight, icon: 'arrow-right' },
		{ action: 'duplicate', label: words.duplicate, icon: 'copy' },
		...(field !== undefined && field.fill !== null && canFill(field.type)
			? [{ action: 'fill', label: assistantWords.fillEmpty, icon: 'spark' } as const]
			: [])
	]);

	let more = $state(false);

	$effect(() => {
		if (!open) more = false;
	});

	function run(action: () => void): void {
		open = false;
		action();
	}

	function onfilterkeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter') {
			event.preventDefault();
			open = false;
		}
		// The menu would read the letters as a search of its items and move focus there.
		if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
	}
</script>

{#snippet filterInput(current: FieldDef)}
	<Input
		aria-label={words.filterOf(current.name)}
		placeholder={words.filter}
		value={filter}
		oninput={(event) => onfilter(event.currentTarget.value)}
		onkeydown={onfilterkeydown}
	/>
{/snippet}

{#snippet item(label: string, action: () => void)}
	<Button variant="ghost" class="justify-start" onclick={() => run(action)}>{label}</Button>
{/snippet}

{#if field && wide.current}
	<Menu bind:open {anchor} label={field.name} {onCloseAutoFocus}>
		<MenuItem icon="arrow-up" checked={sorted === 'asc'} onSelect={() => onsort('asc')}>
			{words.sortAscending}
		</MenuItem>
		<MenuItem icon="arrow-down" checked={sorted === 'desc'} onSelect={() => onsort('desc')}>
			{words.sortDescending}
		</MenuItem>
		{#if addable}
			<MenuItem icon="plus" onSelect={onaddsort}>{words.addSort}</MenuItem>
		{/if}
		{#if sorted !== null}
			<MenuItem icon="x" onSelect={() => onsort(null)}>{words.clearSort}</MenuItem>
		{/if}
		<div class="p-1">{@render filterInput(field)}</div>
		<MenuSub label={ruleWords.calculate} icon="sigma">
			<MenuItem checked={total === null} onSelect={() => ontotal(null)}>
				{ruleWords.noTotal}
			</MenuItem>
			{#each totalsFor(field) as option (option)}
				<MenuItem checked={total === option} onSelect={() => ontotal(option)}>
					{ruleWords.totals[option]}
				</MenuItem>
			{/each}
		</MenuSub>
		{#if field.type !== 'image'}
			<MenuItem icon="view-list" onSelect={() => ongroup(!grouped)}>
				{grouped ? words.ungroup : words.groupRows}
			</MenuItem>
		{/if}
		<MenuSeparator />
		{#if owned}
			<MenuItem icon="pencil" onSelect={() => onaction('rename')}>{common.rename}</MenuItem>
			<MenuItem icon="settings" onSelect={() => onaction('settings')}>{words.editField}</MenuItem>
		{/if}
		<MenuItem icon="color" onSelect={() => onaction('colors')}>{ruleWords.colors}</MenuItem>
		<MenuItem icon="eye-off" onSelect={() => onaction('hide')}>{words.hide}</MenuItem>
		{#if hidden.length > 0}
			<MenuSub label={words.hiddenFields(hidden.length)} icon="eye">
				{#each hidden as other (other.id)}
					<MenuItem icon={fieldIcon(other.type)} onSelect={() => onshow([other.id])}>
						{other.name}
					</MenuItem>
				{/each}
				{#if hidden.length > 1}
					<MenuSeparator />
					<MenuItem icon="eye" onSelect={() => onshow(hidden.map((other) => other.id))}>
						{words.showAll}
					</MenuItem>
				{/if}
			</MenuSub>
		{/if}
		<MenuSeparator />
		<MenuSub icon="more" label={common.more}>
			{#each rare as entry (entry.action)}
				<MenuItem
					icon={entry.icon}
					shortcut={entry.shortcut}
					onSelect={() => onaction(entry.action)}
				>
					{entry.label}
				</MenuItem>
			{/each}
		</MenuSub>
		{#if owned}
			<MenuItem icon="x" onSelect={() => onaction('delete')}>{common.delete}</MenuItem>
		{/if}
	</Menu>
{:else if field}
	<Dialog bind:open title={field.name} typeOnOpen={false} {onCloseAutoFocus}>
		<div class="-mx-2 flex flex-col items-stretch">
			{@render item(words.sortAscending, () => onsort('asc'))}
			{@render item(words.sortDescending, () => onsort('desc'))}
			{#if addable}
				{@render item(words.addSort, onaddsort)}
			{/if}
			{#if sorted !== null}
				{@render item(words.clearSort, () => onsort(null))}
			{/if}
			<div class="px-2 py-1">{@render filterInput(field)}</div>
			<div class="flex items-center gap-3 py-1 pr-2 pl-3">
				<span class="shrink-0 font-medium" aria-hidden="true">{ruleWords.calculate}</span>
				<Select
					class="min-w-0 flex-1"
					aria-label={ruleWords.calculate}
					placeholder={ruleWords.calculate}
					options={[
						{ value: '', label: ruleWords.noTotal },
						...totalsFor(field).map((option) => ({
							value: option,
							label: ruleWords.totals[option]
						}))
					]}
					value={total ?? ''}
					onchange={(picked) => run(() => ontotal(picked === '' ? null : (picked as Total)))}
				/>
			</div>
			{#if field.type !== 'image'}
				{@render item(grouped ? words.ungroup : words.groupRows, () => ongroup(!grouped))}
			{/if}
			{#if owned}
				{@render item(words.editField, () => onaction('settings'))}
			{/if}
			{@render item(ruleWords.colors, () => onaction('colors'))}
			{@render item(words.hide, () => onaction('hide'))}
			{#each hidden as other (other.id)}
				{@render item(words.showField(other.name), () => onshow([other.id]))}
			{/each}
			<Disclosure bind:open={more}>
				<div class="flex flex-col items-stretch pl-3">
					{#each rare as entry (entry.action)}
						{@render item(entry.label, () => onaction(entry.action))}
					{/each}
				</div>
			</Disclosure>
			{#if owned}{@render item(common.delete, () => onaction('delete'))}{/if}
		</div>
	</Dialog>
{/if}
