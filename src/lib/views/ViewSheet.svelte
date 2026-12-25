<script lang="ts">
	import { untrack } from 'svelte';

	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { gridJump } from '#lib/client/grid.svelte.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { tableUrl } from '#lib/client/nav.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import {
		defaultMatch,
		deleteRecords,
		entryFields,
		listLayout,
		updateRecord
	} from '#lib/core/actions.ts';
	import type { FieldDef, Value, ViewConfig, ViewType } from '#lib/core/model.ts';
	import { isDated, isNumeric } from '#lib/core/model.ts';
	import { repeatsRows } from '#lib/core/options.ts';
	import { common } from '#lib/i18n/common.ts';
	import { fields as fieldWords } from '#lib/i18n/fields.ts';
	import { duplicateView } from '#lib/core/duplicate.ts';
	import { isUnnamed, names, screens, viewName } from '#lib/i18n/names.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Select, { type Option } from '#lib/ui/Select.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { legend } from '#lib/ui/styles.ts';

	import EntrySource from './EntrySource.svelte';
	import { VIEW_TYPES, moveView, screenName } from './views.ts';

	let {
		open = $bindable(false),
		tableId,
		viewId
	}: { open?: boolean; tableId: string; viewId: string } = $props();

	const existing = $derived.by(() => {
		void app.version;
		return app.ws.view(viewId);
	});

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});

	const owned = $derived.by(() => {
		void app.version;
		return app.owns(tableId);
	});

	const type = $derived<ViewType>(existing?.type ?? 'grid');
	const config = $derived<ViewConfig>(existing?.config ?? {});

	let draft = $state<string | null>(null);
	let more = $state(false);

	$effect(() => {
		if (!open) more = false;
		else if (existing?.table !== tableId) open = false;
	});

	function commit(set: { name?: string; type?: ViewType; config?: ViewConfig }): void {
		if (existing === undefined) return;
		const label = set.name ?? screenName(existing);
		const record: Record<string, Value> = { ...set };
		if (set.config !== undefined) record.config = JSON.parse(JSON.stringify(set.config)) as Value;
		applyWithUndo(updateRecord(app.ws, existing.id, record), words.changed(label));
	}

	function edit(change: (next: ViewConfig) => void): void {
		const next = structuredClone($state.snapshot(config)) as ViewConfig;
		change(next);
		commit({ config: next });
	}

	function rename(): void {
		if (draft === null || existing === undefined) return;
		const label = draft.trim();
		draft = null;
		if (label === '') {
			if (!isUnnamed(existing)) commit({ name: names.views[type] });
		} else if (label !== viewName(existing)) commit({ name: label });
	}

	$effect(() => {
		if (!open) untrack(rename);
	});

	function pickType(next: ViewType): void {
		if (existing === undefined || next === type) return;
		commit(isUnnamed(existing) ? { type: next, name: names.views[next] } : { type: next });
	}

	function toggle(
		key: 'hidden' | 'fields' | 'match' | 'show' | 'daily',
		id: string,
		fallback: string[]
	): void {
		edit((next) => {
			// Filling another field leaves "last time" on what it is read on now.
			if (key === 'fields') next.match ??= fallbackMatch;
			const list = next[key] ?? fallback;
			const toggled = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
			const at = (item: string): number => fields.findIndex((field) => field.id === item);
			next[key] = key === 'match' ? toggled.sort((a, b) => at(a) - at(b)) : toggled;
		});
	}

	const fillable = $derived(fields.filter((field) => field.type !== 'formula'));
	const fillIn = $derived(entryFields(fields, config).map((field) => field.id));
	const keyCandidates = $derived(
		fillable.filter(
			(field) => field.type === 'choice' || field.type === 'link' || field.type === 'text'
		)
	);
	// The source already keeps its filter field for the day, and its own field varies.
	const dailyCandidates = $derived(
		keyCandidates.filter(
			(field) => field.id !== config.source?.field && field.id !== config.source?.where?.equals
		)
	);
	// A view saved before its form took photos is never rewritten by itself: one tap adds them.
	const missingPhotos = $derived(
		fillable
			.filter((field) => field.type === 'image' && !fillIn.includes(field.id))
			.map((field) => field.id)
	);

	function addPhotos(): void {
		edit((next) => {
			if (next.fields === undefined) {
				next.hidden = next.hidden?.filter((id) => !missingPhotos.includes(id));
			} else {
				next.fields = [...next.fields, ...missingPhotos];
			}
		});
	}
	const fallbackMatch = $derived.by(() => {
		void app.version;
		return defaultMatch(entryFields(fields, config), app.ws.rows(tableId));
	});
	const keepsAlone = $derived.by(() => {
		void app.version;
		return repeatsRows(app.ws, tableId, config);
	});
	const numeric = $derived(
		fields.filter((field) => isNumeric(field.type) || field.type === 'formula')
	);
	const choices = $derived(fields.filter((field) => field.type === 'choice'));
	// An image can't be grouped on, titled by or charted.
	const shown = $derived(fields.filter((field) => field.type !== 'image'));
	const images = $derived(fields.filter((field) => field.type === 'image'));
	const layout = $derived(listLayout(fields, config));
	const autoLayout = $derived(
		listLayout(fields, { ...config, group: undefined, title: undefined })
	);
	const fieldOptions = (list: FieldDef[]): Option[] =>
		list.map((field) => ({ value: field.id, label: field.name, icon: fieldIcon(field.type) }));

	function setGroup(value: string): void {
		edit((next) => {
			if (value === 'auto') delete next.group;
			else next.group = value || null;
		});
	}

	function remove(): void {
		if (existing === undefined) return;
		const label = words.deleted(screenName(existing));
		const group = app.apply(deleteRecords(app.ws, [existing.id]), label);
		showToast(label, group?.id ?? null);
		open = false;
		void goto(tableUrl(tableId));
	}

	const siblings = $derived.by(() => {
		void app.version;
		return app.ws.views(tableId);
	});
	const at = $derived(siblings.findIndex((view) => view.id === viewId));

	function duplicate(): void {
		if (existing === undefined) return;
		const name = names.copy(screenName(existing));
		const made = duplicateView(app.ws, existing.id, name);
		applyWithUndo(made.changes, words.added(name));
		open = false;
		void goto(tableUrl(tableId, made.id));
	}

	const checked = (
		key: 'hidden' | 'fields' | 'match' | 'show' | 'daily',
		field: FieldDef,
		fallback: string[]
	): boolean => (config[key] ?? fallback).includes(field.id);
</script>

{#snippet deleting()}
	<Button variant="ghost" onclick={remove}>{common.delete}</Button>
{/snippet}

<Dialog
	bind:open
	title={words.display}
	typeOnOpen={false}
	onsubmit={() => (open = false)}
	footer={owned ? deleting : undefined}
>
	<div class="flex flex-col gap-3">
		{#if owned}
			<Field label={words.name}>
				<Input
					value={draft ?? (existing === undefined || isUnnamed(existing) ? '' : viewName(existing))}
					placeholder={existing === undefined ? '' : screenName(existing)}
					oninput={(event) => (draft = event.currentTarget.value)}
					onchange={rename}
				/>
			</Field>
		{/if}

		{#if type === 'grid'}
			<fieldset class="flex flex-col gap-1">
				<legend class={legend}>{words.fieldsShown}</legend>
				{#each fields as field (field.id)}
					<div class="flex items-center gap-2">
						<label class="flex min-h-control min-w-0 flex-1 items-center gap-2">
							<Checkbox
								checked={!checked('hidden', field, [])}
								onchange={() => toggle('hidden', field.id, [])}
							/>
							<span class="truncate">{field.name}</span>
						</label>
						{#if !wide.current}
							<IconButton
								icon="more"
								label={words.optionsOf(field.name)}
								onclick={() => {
									open = false;
									gridJump.field = field.id;
								}}
							/>
						{/if}
					</div>
				{/each}
				{#if owned && !wide.current}
					<Button
						variant="ghost"
						class="self-start"
						onclick={() => {
							open = false;
							shell.addingField = true;
						}}
					>
						<Icon name="plus" />{fieldWords.addField}
					</Button>
				{/if}
			</fieldset>
		{:else if type === 'entry'}
			<fieldset class="flex flex-col gap-1">
				<legend class={legend}>{words.fieldsToFill}</legend>
				{#if missingPhotos.length > 0}
					<Button class="self-start" onclick={addPhotos}>
						<Icon name="plus" />{words.addPhotoFields}
					</Button>
				{/if}
				{#each fillable as field (field.id)}
					<label class="flex min-h-control items-center gap-2">
						<Checkbox
							checked={checked('fields', field, fillIn)}
							onchange={() => toggle('fields', field.id, fillIn)}
						/>
						{field.name}
					</label>
				{/each}
			</fieldset>
			{#if config.source === undefined && keyCandidates.length > 0}
				<fieldset class="flex flex-col gap-1">
					<legend class={legend}>{words.lastTimeMatches}</legend>
					{#each keyCandidates as field (field.id)}
						<label class="flex min-h-control items-center gap-2">
							<Checkbox
								checked={checked('match', field, fallbackMatch)}
								onchange={() => toggle('match', field.id, fallbackMatch)}
							/>
							{field.name}
						</label>
					{/each}
				</fieldset>
			{/if}
			{#if dailyCandidates.length > 0}
				<fieldset class="flex flex-col gap-1">
					<legend class={legend}>{words.pickedDaily}</legend>
					{#each dailyCandidates as field (field.id)}
						<label class="flex min-h-control items-center gap-2">
							<Checkbox
								checked={checked('daily', field, [])}
								onchange={() => toggle('daily', field.id, [])}
							/>
							{field.name}
						</label>
					{/each}
				</fieldset>
			{/if}
			<label class="flex min-h-control items-center gap-2">
				<Checkbox
					checked={config.keep ?? keepsAlone}
					onchange={() =>
						edit((next) => {
							const keep = !(config.keep ?? keepsAlone);
							if (keep === keepsAlone) delete next.keep;
							else next.keep = keep;
						})}
				/>
				{words.keepFilled}
			</label>
			<EntrySource {tableId} {config} {edit} />
		{:else if type === 'list'}
			<Field label={words.groupBy}>
				<Select
					options={[
						{ value: 'auto', label: words.automaticGroup(autoLayout.group?.name ?? null) },
						{ value: '', label: words.nothing },
						...fieldOptions(shown)
					]}
					value={config.group === undefined ? 'auto' : (config.group ?? '')}
					onchange={setGroup}
				/>
			</Field>
			<Field label={words.title}>
				<Select
					options={[
						{
							value: '',
							label: words.automaticTitle(
								listLayout(fields, { ...config, title: undefined }).title?.name ?? null
							)
						},
						...fieldOptions(shown)
					]}
					value={config.title ?? ''}
					onchange={(title) => edit((next) => (next.title = title || null))}
				/>
			</Field>
			{#if images.length > 0}
				<Field label={words.cover}>
					<Select
						options={[{ value: '', label: words.nothing }, ...fieldOptions(images)]}
						value={layout.cover?.id ?? ''}
						onchange={(cover) => edit((next) => (next.cover = cover || null))}
					/>
				</Field>
			{/if}
			<fieldset class="flex flex-col gap-1">
				<legend class={legend}>{words.fieldsUnderTitle}</legend>
				{#each fields as field (field.id)}
					<label class="flex min-h-control items-center gap-2">
						<Checkbox
							checked={layout.show.some((item) => item.id === field.id)}
							onchange={() =>
								toggle(
									'show',
									field.id,
									layout.show.map((item) => item.id)
								)}
						/>
						{field.name}
					</label>
				{/each}
			</fieldset>
		{/if}

		{#if owned || type === 'grid'}
			<Disclosure bind:open={more}>
				{#if type === 'grid'}
					<Field label={words.rowHeight}>
						<Select
							options={[
								{ value: 'normal', label: words.rowsNormal },
								{ value: 'tall', label: words.rowsTall }
							]}
							value={config.tall === true ? 'tall' : 'normal'}
							onchange={(height) =>
								edit((next) => {
									if (height === 'tall') next.tall = true;
									else delete next.tall;
								})}
						/>
					</Field>
				{/if}
				{#if owned}
					<div class="flex flex-col gap-1">
						<span class={legend}>{words.showAs}</span>
						<Segmented
							label={words.showAs}
							items={VIEW_TYPES.map(({ id }) => ({
								id,
								label: screens[id],
								active: id === type,
								onclick: () => pickType(id)
							}))}
						/>
					</div>
					<div class="flex flex-wrap gap-1">
						<Button onclick={duplicate}>{words.duplicate}</Button>
						{#if siblings.length > 1}
							<Button
								disabled={at <= 0}
								onclick={() => void moveView(tableId, viewId, at - 1, viewId)}
							>
								{words.moveUp}
							</Button>
							<Button
								disabled={at === siblings.length - 1}
								onclick={() => void moveView(tableId, viewId, at + 1, viewId)}
							>
								{words.moveDown}
							</Button>
						{/if}
					</div>
				{/if}
			</Disclosure>
		{/if}
	</div>
</Dialog>
