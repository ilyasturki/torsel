<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { dropDraft, readDraft, writeDraft } from '#lib/client/drafts.ts';
	import { addedRow, openedForm, refused, typedIn } from '#lib/client/events.ts';
	import { editText, formatValue, readValue } from '#lib/client/format.ts';
	import { beforeLeaving } from '#lib/client/leaving.ts';
	import { dropOffer, holdOffer, offerOf } from '#lib/client/offers.svelte.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { fetchPicked, fillRow } from '#lib/client/lookup.svelte.ts';
	import { choiceChanges, pickedValues, unwritten } from '#lib/client/picked.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { deleteRecords, insertRows, updateRow } from '#lib/core/actions.ts';
	import type { ImageRef } from '#lib/core/images.ts';
	import { imagesOf, imagesValue } from '#lib/core/images.ts';
	import { mapsUrl } from '#lib/core/lookup.ts';
	import type { Found } from '#lib/core/lookup.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { isContact, isDated, isNumeric } from '#lib/core/model.ts';
	import { coerce, freshValue } from '#lib/core/values.ts';
	import { common } from '#lib/i18n/common.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';

	import CellValue from './CellValue.svelte';
	import FieldInput from './FieldInput.svelte';
	import Offers from './Offers.svelte';
	import { invalidText } from './invalid.ts';
	import TypedOffer from './TypedOffer.svelte';

	let {
		open = $bindable(false),
		tableId,
		rowId = null,
		order
	}: {
		open?: boolean;
		tableId: string;
		rowId?: string | null;
		/** The rows ↑ and ↓ walk through, as the view shows them; the table's order otherwise. */
		order?: string[];
	} = $props();

	const PICKED = new Set(['check', 'choice', 'choices', 'link', 'rating', 'image']);

	let current = $state<string | null>(null);
	let values = $state<Record<string, Value>>({});
	let original = $state<Record<string, Value>>({});
	let menu = $state(false);
	/** What is typed in each field, which its value does not hold while it does not read. */
	let texts = $state<Record<string, string>>({});
	/** For each field with text not yet in the row, what the row held when it was typed. */
	let over: Record<string, Value> = {};
	// The fields a page that died left typed, until they are typed in again.
	let restored: Record<string, string> = {};
	// Bumped to redraw a field whose input still holds what was set aside.
	let redrawn = $state<Record<string, number>>({});
	let offers = $state<Record<string, string[]>>({});
	// A new row's pick whose values are still on their way.
	let picking: { field: FieldDef; found: Found } | null = null;
	let pickWrote: Record<string, Value> = {};

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});

	// Fields whose values come from a source, and whether its rows do too.
	const locked = $derived.by(() => {
		void app.version;
		return app.lockedFields(tableId);
	});
	const fixed = $derived.by(() => {
		void app.version;
		return !app.canAddRows(tableId);
	});

	const edits = $derived.by(() => {
		void app.version;
		return app.edits(tableId);
	});

	const stored = $derived.by(() => {
		void app.version;
		return current === null ? undefined : app.ws.live(current);
	});

	const maps = $derived.by(() => {
		void app.version;
		return current === null ? null : mapsUrl(app.ws, current);
	});

	const computed = $derived.by(() => {
		void app.version;
		return current === null ? undefined : app.computed(tableId).get(current);
	});

	const walk = $derived.by(() => {
		void app.version;
		return order ?? app.ws.rows(tableId).map((row) => row.id);
	});
	const at = $derived(current === null ? -1 : walk.indexOf(current));

	const same = (a: Value | undefined, b: Value | undefined): boolean =>
		JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

	function unreadable(field: FieldDef): boolean {
		// Only these hold typed text: a tick, a file and a search box fire `input` too.
		if (!isNumeric(field.type) && !isDated(field.type) && !isContact(field.type)) return false;
		const text = texts[field.id]?.trim() ?? '';
		if (text === '') return false;
		return isContact(field.type)
			? coerce(field, text) === null
			: readValue(field, text) === undefined;
	}

	const dirty = $derived(
		current === null &&
			fields.some((field) => unreadable(field) || !same(values[field.id], original[field.id]))
	);

	/** Changed in this sheet: a value it merely still shows must not replace a newer one. */
	function changed(field: FieldDef): boolean {
		const value = values[field.id];
		if (same(value, original[field.id])) return false;
		return current === null || !same(value, stored?.data[field.id]);
	}

	type RowDraft = {
		values: Record<string, Value>;
		texts: Record<string, string>;
		over?: Record<string, Value>;
	};

	const draftKey = (row: string | null): string => `row.${tableId}.${row ?? ''}`;

	/** What the row does not hold yet, for a page that dies with the sheet open. */
	function remember(): void {
		if (!open) return;
		const draft: RowDraft = { values: {}, texts: {}, over: {} };
		for (const field of fields) {
			if (unreadable(field)) draft.texts[field.id] = texts[field.id];
			else if (changed(field)) draft.values[field.id] = values[field.id];
			else {
				delete over[field.id];
				continue;
			}
			if (!(field.id in over)) over[field.id] = untrack(() => original[field.id]);
			draft.over![field.id] = over[field.id];
		}
		if (Object.keys(draft.values).length + Object.keys(draft.texts).length > 0) {
			writeDraft(draftKey(current), draft);
		} else {
			dropDraft(draftKey(current));
		}
	}

	$effect(remember);

	$effect(() => {
		if (!open) return;
		const key = draftKey(current);
		untrack(() => shell.rowSheets.push(key));
		return () => {
			shell.rowSheets.splice(shell.rowSheets.indexOf(key), 1);
		};
	});

	$effect(() => {
		if (!open || current !== null) return;
		return untrack(() => openedForm('sheet'));
	});

	/** An input takes text its value cannot hold only as typed. */
	async function retype(): Promise<void> {
		await tick();
		for (const [id, text] of Object.entries(texts)) {
			const input = document.getElementById(`row-${id}`);
			if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
				input.value = text;
				input.dispatchEvent(new Event('input', { bubbles: true }));
			}
		}
	}

	function load(id: string | null): void {
		current = id;
		picking = null;
		pickWrote = {};
		offers = {};
		const row = id === null ? undefined : app.ws.live(id);
		const start: Record<string, Value> = {};
		for (const field of app.ws.fields(tableId)) {
			start[field.id] = id === null ? freshValue(field) : (row?.data[field.id] ?? null);
		}
		const draft = readDraft<RowDraft>(draftKey(id));
		values = { ...start, ...draft?.values };
		original = start;
		texts = { ...draft?.texts };
		over = {};
		restored = {};
		if (draft !== null) {
			for (const field of app.ws.fields(tableId)) {
				const value = draft.values[field.id];
				const text = draft.texts[field.id] ?? (value === undefined ? null : editText(field, value));
				if (text === null) continue;
				const base = draft.over?.[field.id] ?? null;
				over[field.id] = id === null ? start[field.id] : base;
				if (id === null) continue;
				restored[field.id] = text;
				if (!same(start[field.id], base)) setAside(field, id, start[field.id]);
			}
			void retype();
		}
	}

	/** The row's newer value stays in the field, and what was typed waits beside it. */
	function setAside(field: FieldDef, row: string, now: Value): void {
		const value = same(values[field.id], original[field.id]) ? undefined : values[field.id];
		const text = restored[field.id];
		if (!same(value, now) && text !== editText(field, now)) {
			holdOffer(row, field.id, { text, value });
		}
		values[field.id] = now;
		delete texts[field.id];
		delete over[field.id];
		delete restored[field.id];
		redrawn[field.id] = (redrawn[field.id] ?? 0) + 1;
	}

	function takeOffer(field: FieldDef): void {
		const offer = current === null ? null : offerOf(current, field.id);
		if (current === null || offer === null) return;
		dropOffer(current, field.id);
		const read = (text: string): Value | undefined => {
			if (!isContact(field.type)) return readValue(field, text);
			return coerce(field, text) === null ? undefined : text;
		};
		const value = offer.value !== undefined ? offer.value : read(offer.text);
		if (value === undefined) {
			texts[field.id] = offer.text;
			void retype();
			return;
		}
		values[field.id] = value;
		delete texts[field.id];
		redrawn[field.id] = (redrawn[field.id] ?? 0) + 1;
		keep(field);
	}

	/** Text not yet in the row that the sheet's own value may be older than. */
	const offerFor = (field: FieldDef): string | null => {
		if (current === null || PICKED.has(field.type)) return null;
		const offer = offerOf(current, field.id);
		if (offer === null || offer.text === editText(field, stored?.data[field.id])) return null;
		return offer.text;
	};

	function reject(field: FieldDef): void {
		showToast(invalidText(field, texts[field.id]));
		// A date's input puts the last date back once left.
		if (field.type === 'date' || field.type === 'datetime') delete texts[field.id];
	}

	/** The sheet leaves this row: what reads is kept, what does not is told. */
	function close(): void {
		keepAll();
		const field = fields.find(unreadable);
		if (field !== undefined && current !== null) reject(field);
		dropDraft(draftKey(current));
	}

	onMount(() =>
		beforeLeaving(() => {
			if (!open) return;
			keepAll();
			remember();
		})
	);

	let shown = false;
	$effect.pre(() => {
		if (open && !shown) load(rowId);
		if (!open && shown) close();
		shown = open;
	});

	// An undo, or a value that arrives, shows in the sheet instead of being written over on leaving.
	$effect(() => {
		void app.version;
		untrack(() => {
			const row = current === null ? undefined : app.ws.live(current);
			if (row === undefined) return;
			for (const field of app.ws.fields(tableId)) {
				const now = row.data[field.id] ?? null;
				if (same(original[field.id], now)) continue;
				if (field.id in restored && !same(now, over[field.id])) setAside(field, row.id, now);
				else if (same(values[field.id], original[field.id])) values[field.id] = now;
				original[field.id] = now;
			}
		});
	});

	async function pick(field: FieldDef, found: Found): Promise<void> {
		const row = current;
		if (row !== null) {
			const last = app.history.at(-1);
			const was = original[field.id];
			keep(field);
			const group = app.history.at(-1) === last ? null : (app.history.at(-1) ?? null);
			const wrote = await fillRow(group, words.rowChanged, row, field, found, was);
			if (current === row && wrote !== null) offers = wrote.offers;
			return;
		}
		const asked = { field, found };
		picking = asked;
		const item = await fetchPicked(field, found);
		if (picking !== asked) return;
		picking = null;
		if (item === null || !open || values[field.id] !== found.title) return;
		const picked = pickedValues(app.ws, field, item, unwritten(values, pickWrote));
		pickWrote = { ...pickWrote, ...picked.values };
		offers = picked.offers;
		Object.assign(values, picked.values);
	}

	function keep(field: FieldDef): void {
		if (current === null || stored === undefined || unreadable(field)) return;
		if (changed(field)) {
			const write = { [field.id]: values[field.id] };
			applyWithUndo(
				[...choiceChanges(app.ws, write), ...updateRow(app.ws, current, write)],
				words.rowChanged
			);
		}
		original[field.id] = values[field.id];
	}

	function keepAll(): void {
		if (current === null || stored === undefined) return;
		const writes: Record<string, Value> = {};
		for (const field of fields) {
			if (unreadable(field)) continue;
			if (changed(field)) writes[field.id] = values[field.id];
			original[field.id] = values[field.id];
		}
		if (Object.keys(writes).length > 0) {
			applyWithUndo(
				[...choiceChanges(app.ws, writes), ...updateRow(app.ws, current, writes)],
				words.rowChanged
			);
		}
	}

	/** Images finish preparing after a tap: they go to the row they were added on, even once the sheet has moved to the next. */
	function addImagesTo(
		row: string | null,
		field: FieldDef,
		added: ImageRef[],
		shown: boolean
	): void {
		// A new row's form that closed meanwhile was saved or dropped without them: no other row takes them.
		if (row === null) {
			if (shown) set(field, imagesValue([...imagesOf(values[field.id]), ...added]));
			return;
		}
		const next = imagesValue([...imagesOf(app.ws.live(row)?.data[field.id]), ...added]);
		applyWithUndo(updateRow(app.ws, row, { [field.id]: next }), words.rowChanged);
		if (row === current) values[field.id] = original[field.id] = next;
	}

	function set(field: FieldDef, value: Value): void {
		if (!same(values[field.id], value)) {
			delete restored[field.id];
			if (current === null) typedIn('sheet');
		}
		values[field.id] = value;
		if (PICKED.has(field.type)) keep(field);
	}

	function leave(field: FieldDef, event: FocusEvent): void {
		const to = event.relatedTarget;
		const wrapper = event.currentTarget as HTMLElement;
		if (to instanceof Node && wrapper.contains(to)) return;
		keep(field);
		// Still the active element: the window lost focus, the field did not.
		if (current !== null && unreadable(field) && !wrapper.contains(document.activeElement)) {
			reject(field);
		}
	}

	function step(by: number): void {
		const next = walk[at + by];
		if (next === undefined) return;
		close();
		load(next);
	}

	function submit(): void {
		if (current === null) {
			const bad = fields.find(unreadable);
			if (bad !== undefined) {
				refused('add', 'unreadable');
				reject(bad);
				return;
			}
			const { changes, ids } = insertRows(app.ws, tableId, [values]);
			const group = app.apply([...choiceChanges(app.ws, values), ...changes], words.rowAdded);
			showToast(words.rowAdded, group?.id ?? null);
			addedRow('sheet', ids[0], group?.id);
			if (picking !== null && values[picking.field.id] === picking.found.title) {
				void fillRow(group, words.rowAdded, ids[0], picking.field, picking.found);
			}
			picking = null;
		}
		open = false;
	}

	function remove(): void {
		if (current === null) return;
		const group = app.apply(deleteRecords(app.ws, [current]), words.rowDeleted);
		showToast(words.rowDeleted, group?.id ?? null);
		dropDraft(draftKey(current));
		current = null;
		open = false;
	}

	const title = $derived.by(() => {
		void app.version;
		const primary = app.ws.primaryField(tableId);
		const named = primary === undefined ? '' : formatValue(primary, stored?.data[primary.id]);
		return current === null ? shellWords.newRow : named || words.row;
	});
</script>

{#snippet adding()}
	<div class="flex-1"></div>
	<Button variant="primary" onclick={submit}>{common.add}</Button>
{/snippet}

<Dialog
	bind:open
	{title}
	{dirty}
	wide
	readFirst={current !== null}
	onsubmit={submit}
	footer={current === null ? adding : undefined}
>
	{#snippet actions()}
		{#if current !== null}
			{#if walk.length > 1}
				<span class="text-sm text-ink-3 tabular-nums max-sm:hidden">
					{words.position(at + 1, walk.length)}
				</span>
				<IconButton
					icon="arrow-up"
					label={words.previousRow}
					disabled={at <= 0}
					onclick={() => step(-1)}
				/>
				<IconButton
					icon="arrow-down"
					label={words.nextRow}
					disabled={at === -1 || at >= walk.length - 1}
					onclick={() => step(1)}
				/>
			{/if}
			{#if !fixed || maps !== null}
				<Menu bind:open={menu} label={words.row} align="end">
					{#snippet trigger(props)}
						<IconButton {...props} icon="more" label={common.more} tooltip={false} />
					{/snippet}
					{#if maps !== null}
						<MenuItem icon="link" onSelect={() => window.open(maps, '_blank', 'noopener')}>
							{gridWords.openMaps}
						</MenuItem>
					{/if}
					{#if !fixed}<MenuItem icon="x" onSelect={remove}>{words.deleteRow}</MenuItem>{/if}
				</Menu>
			{/if}
		{/if}
	{/snippet}

	<div class="flex flex-col gap-2">
		{#each fields as field (`${current}-${field.id}-${redrawn[field.id] ?? 0}`)}
			{@const row = current}
			{@const typed = offerFor(field)}
			<div
				class="grid items-center gap-1 sm:grid-cols-props sm:gap-2"
				data-enters
				onfocusout={(event) => leave(field, event)}
				oninput={(event) => {
					if (
						event.target instanceof HTMLInputElement ||
						event.target instanceof HTMLTextAreaElement
					) {
						texts[field.id] = event.target.value;
						// Typed in again, it is this sheet's own.
						if (event.isTrusted) {
							delete restored[field.id];
							if (current === null) typedIn('sheet');
						}
					}
				}}
			>
				<label
					for="row-{field.id}"
					class="flex min-w-0 items-center gap-2 px-2 text-ink-3 max-sm:text-sm"
				>
					<Icon name={fieldIcon(field.type)} class="size-4 shrink-0 text-ink-3" />
					<span class="truncate">{field.name}</span>
				</label>
				{#if field.type === 'formula'}
					<p id="row-{field.id}" class="flex min-h-control min-w-0 items-center px-2">
						<span class="min-w-0 truncate">
							<CellValue {field} value={computed?.[field.id] ?? null} />
						</span>
					</p>
				{:else if locked.has(field.id)}
					<p
						id="row-{field.id}"
						class="flex min-h-control min-w-0 items-center gap-3 px-2"
						aria-readonly="true"
					>
						<span class="min-w-0 truncate">
							<CellValue {field} value={stored?.data[field.id] ?? null} />
						</span>
						{#if edits}<Icon name="lock" class="ml-auto size-4 shrink-0 text-ink-3" />{/if}
					</p>
				{:else}
					<div class="min-w-0 {field.type === 'check' ? 'flex h-control items-center px-2' : ''}">
						<FieldInput
							id="row-{field.id}"
							{field}
							bind:value={() => values[field.id], (next) => set(field, next ?? null)}
							onimages={(added, shown) => addImagesTo(row, field, added, shown)}
							onfound={(found) => void pick(field, found)}
						/>
						{#if offers[field.id] !== undefined}
							<div class="pt-1">
								<Offers
									id={field.id}
									names={offers[field.id]}
									value={values[field.id]}
									onpick={(next) => set(field, next)}
								/>
							</div>
						{/if}
					</div>
				{/if}
				{#if typed !== null && row !== null}
					<div class="sm:col-start-2">
						<TypedOffer
							text={typed}
							onreplace={() => takeOffer(field)}
							ondismiss={() => dropOffer(row, field.id)}
						/>
					</div>
				{/if}
			</div>
		{/each}
	</div>
</Dialog>
