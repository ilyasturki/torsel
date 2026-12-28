<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { backLayer } from '#lib/client/back.ts';
	import {
		affixes,
		bareText,
		currencyName,
		editText,
		formatNumber,
		formatValue,
		otherCurrency
	} from '#lib/client/format.ts';
	import { beforeLeaving } from '#lib/client/leaving.ts';
	import { choiceChanges } from '#lib/client/picked.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { updateRow } from '#lib/core/actions.ts';
	import { sameValue } from '#lib/core/entry.ts';
	import { imagesOf } from '#lib/core/images.ts';
	import type { Change, FieldDef, Rec, Value } from '#lib/core/model.ts';
	import { hasChoices, isDated, isNumeric } from '#lib/core/model.ts';
	import { MAX_CELL, currencyOf, freshValue, ratingScale } from '#lib/core/values.ts';
	import { common } from '#lib/i18n/common.ts';
	import { fields as fieldWords } from '#lib/i18n/fields.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import CalendarPopover from '#lib/ui/CalendarPopover.svelte';
	import Drawer from '#lib/ui/Drawer.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Portal from '#lib/ui/Portal.svelte';
	import { focus } from '#lib/ui/styles.ts';
	import Textarea from '#lib/ui/Textarea.svelte';

	import { typedIn } from './cell-limit.ts';
	import CellValue from './CellValue.svelte';
	import DatePanel from './DatePanel.svelte';
	import { dayPicked } from './dates.ts';
	import DurationInput from './DurationInput.svelte';
	import GridPicker from './GridPicker.svelte';
	import {
		cellReader,
		cellValue,
		clearChanges,
		copyText,
		fillSelection,
		linkOptions,
		parseTsv,
		pasteChanges,
		summarize,
		toHtml,
		toTsv
	} from './grid.ts';
	import ImageCell from './ImageCell.svelte';
	import { invalidText } from './invalid.ts';
	import { alikeIn, compared } from './wide.ts';

	let {
		tableId,
		rows,
		fields,
		title,
		name,
		ondrop,
		onclose
	}: {
		tableId: string;
		rows: Rec[];
		fields: FieldDef[];
		/** The field that names a row. */
		title: FieldDef | undefined;
		name: (row: Rec) => string;
		ondrop: (id: string) => void;
		onclose: () => void;
	} = $props();

	const computed = $derived.by(() => {
		void app.version;
		return app.computed(tableId);
	});
	const locked = $derived.by(() => {
		void app.version;
		return app.lockedFields(tableId);
	});
	const owned = $derived.by(() => {
		void app.version;
		return app.owns(tableId);
	});

	const read = (row: Rec, field: FieldDef): Value | undefined => cellValue(row, field, computed);
	const alike = (field: FieldDef): boolean => alikeIn(rows, field, read);

	// The lines keep their places while their values are edited; only other rows or columns sort them again.
	const layout = $derived(
		JSON.stringify([
			rows.map((row) => row.id),
			fields.map((field) => field.id),
			title !== undefined && alike(title)
		])
	);
	const order = $derived.by(() => {
		void layout;
		return untrack(() => compared(fields, title, rows, read));
	});
	/** The title all rows share is a line too, drawn as the panel's name. */
	const lines = $derived.by(() => {
		void app.version;
		return [...order.lines, ...(order.head ? [order.head] : [])].map(
			(field) => app.ws.field(field.id) ?? field
		);
	});
	const merged = $derived.by(() => {
		void app.version;
		return lines.map((field) => field.id !== order.lead?.id && alike(field));
	});

	type Spot = { field: string; col: number };

	let anchor = $state<Spot | null>(null);
	let head = $state<Spot | null>(null);

	const lineOf = (spot: Spot | null): number =>
		lines.findIndex((field) => field.id === spot?.field);
	const colOf = (spot: Spot | null): number => Math.min(spot?.col ?? 0, rows.length - 1);

	const box = $derived.by(() => {
		const from = lineOf(anchor);
		const to = lineOf(head);
		if (from === -1 || to === -1) return null;
		return {
			top: Math.min(from, to),
			bottom: Math.max(from, to),
			left: Math.min(colOf(anchor), colOf(head)),
			right: Math.max(colOf(anchor), colOf(head))
		};
	});

	/** The selected cells line by line; a merged one stands for every row. */
	const chosen = $derived(
		box === null
			? []
			: lines.slice(box.top, box.bottom + 1).map((field, at) => ({
					field,
					merged: merged[box.top + at],
					rows: merged[box.top + at] ? rows : rows.slice(box.left, box.right + 1)
				}))
	);
	const size = $derived(
		chosen.reduce((total, line) => total + (line.merged ? 1 : line.rows.length), 0)
	);

	const figures = $derived.by(() => {
		if (size < 2) return [];
		const found = chosen.flatMap(
			(line) =>
				summarize(line.merged ? line.rows.slice(0, 1) : line.rows, [line.field], computed) ?? []
		);
		if (found.length === 0) return [];
		const sum = found.reduce((total, one) => total + one.sum, 0);
		const count = found.reduce((total, one) => total + one.count, 0);
		const from = found.every((one) => one.field?.id === found[0].field?.id) ? found[0].field : null;
		const said = (value: number): string => (from ? formatValue(from, value) : formatNumber(value));
		return [
			[words.sum, said(sum)],
			[words.average, said(sum / count)],
			[words.count, formatNumber(count)]
		];
	});

	const writable = (field: FieldDef): boolean =>
		!app.readOnly && !locked.has(field.id) && field.type !== 'formula';

	function select(r: number, c: number, extend = false): void {
		const field = lines[Math.min(lines.length - 1, Math.max(0, r))];
		if (field === undefined) return;
		head = { field: field.id, col: Math.min(rows.length - 1, Math.max(0, c)) };
		if (!extend || anchor === null) anchor = head;
	}

	const cellId = (field: string, col: number): string => `compare-${field}-${col}`;
	const headId = $derived(
		head === null
			? undefined
			: cellId(head.field, merged[lineOf(head)] ? 0 : Math.min(head.col, rows.length - 1))
	);

	async function reveal(): Promise<void> {
		await tick();
		if (headId === undefined) return;
		document.getElementById(headId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function put(field: FieldDef, ids: string[], value: Value): void {
		const changes: Change[] = ids.flatMap((id) => {
			const row = app.ws.live(id);
			return row === undefined || sameValue(row.data[field.id] ?? null, value)
				? []
				: updateRow(app.ws, id, { [field.id]: value });
		});
		if (changes.length === 0) return;
		const all = [...choiceChanges(app.ws, { [field.id]: value }), ...changes];
		if (ids.length > 1) {
			applyWithUndo(all, words.sharedChanged(field.name, ids.length));
		} else if (matchMedia('(pointer: coarse)').matches) {
			applyWithUndo(all, words.cellChanged(field.name));
		} else {
			app.apply(all, words.cellChanged(field.name));
		}
	}

	type Editing = { field: string; ids: string[]; initial: string; typed: boolean };

	let editing = $state.raw<Editing | null>(null);
	let draft = $state('');
	let seed = $state('');
	let drawer = $state<'date' | 'duration' | null>(null);
	let drawerValue = $state<Value>(null);
	let editorBox = $state<HTMLElement>();
	let imageCell = $state.raw<{
		row: string;
		also: string[];
		field: FieldDef;
		edit: boolean;
	} | null>(null);
	let grid = $state<HTMLElement>();

	const affixed = (field: FieldDef): boolean =>
		field.type === 'currency' || field.type === 'percent' || field.type === 'number';

	const backToCells = (): void => grid?.focus({ preventScroll: true });

	function begin(typed?: string, touch = false): void {
		const r = lineOf(head);
		const field = lines[r];
		const row = rows[colOf(head)];
		if (field === undefined || row === undefined) return;
		const ids = (merged[r] ? rows : [row]).map((one) => one.id);
		const held = row.data[field.id];
		if (field.type === 'image') {
			const edit = writable(field);
			if (edit || imagesOf(held).length > 0) {
				imageCell = { row: ids[0], also: ids.slice(1), field, edit };
			}
			return;
		}
		if (!writable(field)) return;
		if (field.type === 'check') {
			put(field, ids, !(held === true || held === 1));
			return;
		}
		const initial =
			typeof held === 'number' && affixed(field) ? bareText(field, held) : editText(field, held);
		// Typed over a range, the range stays for Ctrl+Enter to fill.
		if (typed === undefined) anchor = head;
		drawer = !touch || wide.current ? null : isDated(field.type) ? 'date' : null;
		if (touch && !wide.current && field.type === 'duration') drawer = 'duration';
		drawerValue = held ?? freshValue(field) ?? null;
		seed = typed ?? '';
		draft = typed ?? initial;
		editing = { field: field.id, ids, initial, typed: typed !== undefined };
	}

	/** False when what is typed is no value of this column. */
	function commit(leaving = false): boolean {
		const target = editing;
		if (target === null) return true;
		const field = app.ws.field(target.field);
		if (field !== undefined && drawer === null && draft !== target.initial) {
			const foreign = field.type === 'currency' && otherCurrency(draft, currencyOf(field));
			const value = foreign ? undefined : cellReader(app.ws)(field, draft);
			if (value === undefined) {
				showToast(
					foreign ? words.otherCurrency(currencyName(currencyOf(field))) : invalidText(field, draft)
				);
				if (leaving) editing = null;
				return false;
			}
			editing = null;
			put(field, target.ids, value);
		}
		editing = null;
		return true;
	}

	function move(down: number, across: number): void {
		let r = lineOf(head) + down;
		let c = colOf(head) + across;
		if (across !== 0 && (c < 0 || c >= rows.length || merged[lineOf(head)])) {
			c = across > 0 ? 0 : rows.length - 1;
			r += across;
		}
		if (down !== 0 || across !== 0) select(r, c);
		backToCells();
		void reveal();
	}

	function settle(value: Value | undefined, down = 0, across = 0): void {
		const target = editing;
		if (target === null) return;
		editing = null;
		const field = app.ws.field(target.field);
		if (field !== undefined && value !== undefined) put(field, target.ids, value);
		move(down, across);
	}

	function done(down = 0, across = 0): void {
		if (commit()) move(down, across);
	}

	/** Each line of the matrix goes to its column, and a merged cell writes its value in every row. */
	function write(
		matrix: string[][],
		top: number,
		left: number,
		label: (n: number) => string
	): void {
		const changes: Change[] = [];
		let written = 0;
		let skipped = 0;
		let kept = 0;
		let note: string | null = null;
		matrix.forEach((texts, offset) => {
			const field = lines[top + offset];
			if (field === undefined) return;
			const shared = merged[top + offset];
			const targets = shared ? rows : rows.slice(left, left + texts.length);
			const cells = shared ? 1 : targets.length;
			if (field.type === 'formula') {
				kept += cells;
				return;
			}
			const paste = pasteChanges(
				app.ws,
				tableId,
				[field],
				targets,
				{ row: 0, col: 0 },
				targets.map((_, at) => [texts[shared ? 0 : at]]),
				{ locked, adds: false, newChoices: owned }
			);
			changes.push(...paste.changes);
			const missed = Math.min(cells, paste.skipped);
			const held = Math.min(cells - missed, paste.kept);
			skipped += missed;
			kept += held;
			written += cells - missed - held;
			if (paste.foreign !== null) note = words.otherCurrency(currencyName(paste.foreign));
			else if (paste.long > 0) note = fieldWords.tooLong(MAX_CELL);
		});
		const said = label(written);
		const group = app.apply(changes, said);
		if (group !== null || skipped + kept > 0) {
			showToast(
				note ?? (skipped + kept > 0 ? words.pasted(written, skipped, kept) : said),
				group?.id ?? null
			);
		}
	}

	function fill(): void {
		if (box === null || size < 2) {
			done();
			return;
		}
		editing = null;
		write(
			fillSelection([[draft]], box.bottom - box.top + 1, box.right - box.left + 1),
			box.top,
			box.left,
			words.filled
		);
		backToCells();
	}

	function clear(): number | null {
		const changes = chosen.flatMap((line) =>
			writable(line.field) ? clearChanges(app.ws, [line.field], line.rows) : []
		);
		return applyWithUndo(changes, words.cleared(changes.length))?.id ?? null;
	}

	function cells(): string[][] {
		if (box === null) return [];
		const { left, right } = box;
		return chosen.map((line) =>
			rows
				.slice(left, right + 1)
				.map((row) => copyText(app.ws, line.field, read(line.merged ? rows[0] : row, line.field)))
		);
	}

	let catcher = $state<HTMLTextAreaElement>();
	let release: ReturnType<typeof setTimeout> | undefined;

	function dropCatcher(): void {
		clearTimeout(release);
		if (catcher !== undefined) catcher.value = '';
		backToCells();
	}

	// WebKit fires no clipboard event on a page with nothing selected, so the shortcut's default action gets a selected field to act on.
	function armCatcher(text: string): void {
		if (!catcher) return;
		catcher.value = text;
		catcher.focus({ preventScroll: true });
		catcher.select();
		clearTimeout(release);
		release = setTimeout(dropCatcher, 100);
	}

	function oncopy(event: ClipboardEvent, cut: boolean): void {
		if (event.clipboardData === null) return;
		event.clipboardData.setData('text/plain', catcher?.value ?? '');
		event.clipboardData.setData('text/html', toHtml(cells()));
		event.preventDefault();
		const count = size;
		dropCatcher();
		const undo = cut ? clear() : null;
		showToast(cut ? words.cut(count) : words.copied(count), undo);
	}

	function onpaste(event: ClipboardEvent): void {
		dropCatcher();
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (box === null || text === '') return;
		event.preventDefault();
		const matrix = fillSelection(
			parseTsv(text),
			box.bottom - box.top + 1,
			box.right - box.left + 1
		);
		write(matrix, box.top, box.left, words.pasteLabel);
	}

	function copyFigure(text: string): void {
		void navigator.clipboard.writeText(text);
		showToast(words.copied(1));
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.target !== grid || head === null) return;
		const command = event.metaKey || event.ctrlKey;
		const key = event.key.toLowerCase();
		const r = lineOf(head);
		const c = colOf(head);
		const type = lines[r]?.type;
		const moves: Record<string, [number, number]> = {
			ArrowUp: [r - 1, c],
			ArrowDown: [r + 1, c],
			ArrowLeft: [r, c - 1],
			ArrowRight: [r, c + 1],
			Home: [r, 0],
			End: [r, rows.length - 1]
		};
		if (moves[event.key] !== undefined) {
			select(...moves[event.key], event.shiftKey);
			void reveal();
		} else if (event.key === 'Tab') {
			const step = event.shiftKey ? -1 : 1;
			const off = merged[r] || c + step < 0 || c + step >= rows.length;
			// Off either end of the cells, Tab leaves them.
			if (off && (r + step < 0 || r + step >= lines.length)) return;
			move(0, step);
		} else if (event.key === 'Enter' || event.key === 'F2') {
			begin();
		} else if (event.key === 'Escape') {
			if (size < 2) return;
			anchor = head;
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			clear();
		} else if (command && (key === 'c' || key === 'x')) {
			armCatcher(toTsv(cells()));
			return;
		} else if (command && key === 'v') {
			armCatcher('');
			return;
		} else if (command && key === 'a') {
			anchor = { field: lines[0].id, col: 0 };
			head = { field: lines[lines.length - 1].id, col: rows.length - 1 };
		} else if (event.key === ' ' && (type === 'check' || type === 'image')) {
			begin();
		} else if (event.key.length === 1 && !command && !event.altKey) {
			if (type !== 'check' && type !== 'image') begin(event.key);
		} else {
			return;
		}
		event.preventDefault();
	}

	function ondraftkeydown(event: KeyboardEvent): void {
		const step = event.shiftKey ? -1 : 1;
		const long = editing !== null && app.ws.field(editing.field)?.type === 'longtext';
		if (event.key === 'Enter' && long && event.shiftKey) return;
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) fill();
		else if (event.key === 'Enter') done(step, 0);
		else if (event.key === 'Tab') done(0, step);
		else if (event.key === 'Escape') {
			event.stopPropagation();
			editing = null;
			backToCells();
		} else return;
		event.preventDefault();
	}

	function onfieldblur(event: FocusEvent): void {
		// The window lost focus, not the cell: the editor stays.
		if (document.activeElement !== event.currentTarget) commit(true);
	}

	let pointer = 'mouse';
	let dragging = false;
	let dragged = false;
	let wasActive = false;

	const own = (event: Event): boolean =>
		['input', 'textarea', 'button'].some((tag) => (event.target as Element).closest(tag) !== null);

	const at = (r: number, c: number): boolean =>
		lineOf(head) === r && (merged[r] || colOf(head) === c);

	function onpointerdown(event: PointerEvent, r: number, c: number): void {
		pointer = event.pointerType;
		if (pointer === 'touch' || event.button !== 0 || own(event)) return;
		commit(true);
		wasActive = document.activeElement === grid && !event.shiftKey && size === 1 && at(r, c);
		dragged = false;
		dragging = true;
		select(r, c, event.shiftKey);
		addEventListener('pointerup', () => (dragging = false), { once: true });
	}

	function onpointerenter(r: number, c: number): void {
		if (!dragging || at(r, c)) return;
		dragged = true;
		select(r, c, true);
	}

	function onmousedown(event: MouseEvent): void {
		if (own(event)) return;
		event.preventDefault();
		if (pointer !== 'touch') backToCells();
	}

	function onclick(event: MouseEvent, r: number, c: number): void {
		if (own(event)) return;
		const field = lines[r];
		const target = event.target as Element;
		if (target.closest('a[href]') !== null) {
			if (pointer !== 'touch') return;
			event.preventDefault();
		}
		const stars = target.closest<HTMLElement>('[data-stars]');
		if (field.type === 'rating' && stars !== null && !dragged && !event.shiftKey) {
			if (!writable(field)) return;
			const { min, max, step } = ratingScale(field);
			const bounds = stars.getBoundingClientRect();
			const share = ((event.clientX - bounds.left) / bounds.width) * max;
			const star = step === 0.5 ? Math.ceil(share * 2) / 2 : Math.ceil(share);
			const picked = Math.min(max, Math.max(min === 0 ? step : min, star));
			const targets = merged[r] ? rows : [rows[c]];
			put(
				field,
				targets.map((row) => row.id),
				picked === targets[0].data[field.id] ? null : picked
			);
		} else if (pointer === 'touch') {
			commit(true);
			select(r, c);
			begin(undefined, true);
		} else if (
			!dragged &&
			!event.shiftKey &&
			(field.type === 'check' || field.type === 'link' || hasChoices(field.type) || wasActive)
		) {
			begin();
		}
	}

	function ondblclick(event: MouseEvent): void {
		if (editing === null && !own(event)) begin();
	}

	function onwindowkeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		// A field being typed in keeps its Escape; a ticked box does not.
		if ((event.target as Element).matches?.(':read-write')) return;
		event.preventDefault();
		onclose();
	}

	onMount(() => beforeLeaving(() => void commit(true)));

	const options = (field: FieldDef): { id: string; label: string; color?: string | null }[] =>
		hasChoices(field.type)
			? field.choices.map((choice) => ({
					id: choice.name,
					label: choice.name,
					color: choice.color
				}))
			: linkOptions(app.ws, field.target);
</script>

{#snippet editor(field: FieldDef, value: Value | undefined)}
	{@const numeric = isNumeric(field.type) && field.type !== 'rating'}
	{#if field.type === 'choice' || field.type === 'choices' || field.type === 'link'}
		{@const target = editing}
		<GridPicker
			label={field.name}
			options={options(field)}
			value={typeof value === 'string' ? value : null}
			values={field.type === 'choices' ? (Array.isArray(value) ? value.map(String) : []) : null}
			{seed}
			onquery={() => undefined}
			creatable={owned && hasChoices(field.type)}
			onpick={(picked, down, across) => {
				if (editing === target) settle(picked, down, across);
			}}
			onkeep={(down, across) => settle(undefined, down, across)}
			oncancel={() => {
				if (editing === target) editing = null;
			}}
		/>
	{:else if field.type === 'longtext'}
		<Textarea
			fixed
			{@attach (node: HTMLTextAreaElement) => {
				node.focus();
				node.setSelectionRange(node.value.length, node.value.length);
			}}
			class="absolute top-0 left-0 z-20 h-32 w-full min-w-64 resize-none bg-raised px-3 py-2 text-left font-normal shadow-float ring-2 ring-accent outline-none ring-inset"
			aria-label={field.name}
			autocomplete="off"
			value={draft}
			oninput={(event) => (draft = typedIn(event.currentTarget, draft))}
			onkeydown={ondraftkeydown}
			onblur={onfieldblur}
		/>
	{:else if drawer === null}
		{@const marks = affixed(field) ? affixes(field) : null}
		<div
			bind:this={editorBox}
			class="absolute inset-0 z-1 flex items-center bg-raised font-normal ring-2 ring-accent ring-inset"
		>
			{#if marks?.prefix}
				<span class="shrink-0 pl-3 text-ink-3" aria-hidden="true">{marks.prefix}</span>
			{/if}
			<Input
				bare
				{@attach (node: HTMLInputElement) => {
					node.focus();
					// A number is replaced more than edited; one opened by typing keeps what was typed.
					if (numeric && !untrack(() => editing?.typed)) node.select();
					else node.setSelectionRange(node.value.length, node.value.length);
				}}
				class="h-full min-w-0 flex-1 bg-transparent px-3 outline-none {numeric ? 'text-right' : ''}"
				aria-label={field.name}
				inputmode={numeric && field.type !== 'duration' ? 'decimal' : undefined}
				enterkeyhint="done"
				autocomplete="off"
				value={draft}
				oninput={(event) => (draft = typedIn(event.currentTarget, draft))}
				onkeydown={ondraftkeydown}
				onblur={onfieldblur}
			/>
			{#if marks?.suffix}
				<span class="shrink-0 pr-3 text-ink-3" aria-hidden="true">{marks.suffix}</span>
			{/if}
		</div>
		{#if isDated(field.type) && editorBox}
			{@const typed = cellReader(app.ws)(field, draft)}
			<CalendarPopover
				anchor={editorBox}
				value={typeof typed === 'string' ? typed : typeof value === 'string' ? value : null}
				onpick={(day) => settle(dayPicked(field, value, day))}
			/>
		{/if}
	{/if}
{/snippet}

{#snippet content(field: FieldDef, value: Value | undefined)}
	{#if field.type === 'check'}
		<span class="flex size-4 items-center justify-center rounded-box ring-1 ring-edge">
			<CellValue {field} {value} />
		</span>
	{:else}
		<CellValue {field} {value} stars />
	{/if}
{/snippet}

{#snippet cell(field: FieldDef, r: number, c: number)}
	{@const shared = merged[r]}
	{@const row = rows[c]}
	{@const value = read(row, field)}
	{@const lead = field.id === order.lead?.id}
	{@const inRange =
		box !== null &&
		r >= box.top &&
		r <= box.bottom &&
		(shared || (c >= box.left && c <= box.right))}
	<td
		id={cellId(field.id, c)}
		role="gridcell"
		colspan={shared ? rows.length : undefined}
		aria-selected={inRange}
		aria-readonly={!writable(field) || undefined}
		class="relative h-cell border-r border-b border-r-rule-col border-b-rule p-0 {shared
			? ''
			: rows.length > 6
				? 'w-38 max-w-38 min-w-38 max-sm:w-30 max-sm:max-w-30 max-sm:min-w-30'
				: 'w-48 max-w-48 min-w-48 max-sm:w-30 max-sm:max-w-30 max-sm:min-w-30'} {lead
			? 'bg-band font-semibold'
			: ''}"
		onpointerdown={(event) => onpointerdown(event, r, c)}
		onpointerenter={() => onpointerenter(r, c)}
		{onmousedown}
		onclick={(event) => onclick(event, r, c)}
		{ondblclick}
	>
		<div
			class="absolute inset-0 flex items-center gap-1 px-3 {shared
				? 'justify-center'
				: 'overflow-hidden'} {!shared && !lead && isNumeric(field.type) && field.type !== 'rating'
				? 'justify-end'
				: ''} {field.type === 'formula' ? 'text-ink-3' : ''} {inRange && size > 1
				? 'bg-selected'
				: 'hover:bg-tint'} {at(r, c) ? 'ring-2 ring-accent ring-inset' : ''}"
		>
			{#if shared}
				<!-- Kept in sight when the middle of a wide cell has scrolled away. -->
				<span class="sticky right-3 left-35 flex max-w-full min-w-0 max-sm:left-31">
					{@render content(field, value)}
				</span>
			{:else}
				<span class="flex min-w-0 {lead ? 'flex-1' : ''}">{@render content(field, value)}</span>
				{#if lead && rows.length > 1}
					<IconButton
						icon="x"
						label={words.dropRow(name(row))}
						tooltip={false}
						class="-mr-2 size-6.5! shrink-0 text-ink-3 pointer-coarse:size-10!"
						onclick={() => ondrop(row.id)}
					/>
				{/if}
			{/if}
		</div>
		{#if editing?.field === field.id && (shared || editing.ids[0] === row.id)}
			{@render editor(field, value)}
		{/if}
	</td>
{/snippet}

<svelte:window onkeydown={onwindowkeydown} />

<!-- The page under it is isolated, so a phone's full screen leaves it to cover the dock. -->
<Portal disabled={wide.current}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		role={wide.current ? 'region' : 'dialog'}
		aria-label={words.compare}
		class="fixed inset-0 z-40 flex flex-col overflow-hidden bg-float pt-safe pb-safe sm:absolute sm:inset-auto sm:bottom-18 sm:left-4 sm:max-h-[calc(100%-6rem)] sm:max-w-[calc(100%-2rem)] sm:rounded-panel sm:py-0 sm:shadow-float"
		{@attach backLayer(onclose)}
		{onkeydown}
	>
		<Textarea
			fixed
			bind:ref={catcher}
			class="pointer-events-none fixed top-0 left-0 size-px opacity-0"
			aria-hidden="true"
			tabindex={-1}
			oncopy={(event) => oncopy(event, false)}
			oncut={(event) => oncopy(event, true)}
			{onpaste}
		/>
		<div
			class="flex shrink-0 items-center gap-2 border-b border-rule-strong px-2 py-2 max-sm:gap-1 max-sm:px-1"
		>
			<IconButton
				icon="arrow-left"
				label={words.backToList}
				class="sm:hidden"
				tooltip={false}
				onclick={onclose}
			/>
			{#if order.head}
				{@const r = lines.length - 1}
				{@const field = lines[r]}
				{@const value = read(rows[0], field)}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
				<div
					id={cellId(field.id, 0)}
					role="gridcell"
					aria-label={field.name}
					aria-selected={lineOf(head) === r}
					class="relative flex h-control min-w-0 items-center rounded-box px-2 text-title font-semibold tight hover:bg-tint {lineOf(
						head
					) === r
						? 'ring-2 ring-accent ring-inset'
						: ''} {editing?.field === field.id ? 'min-w-56' : ''}"
					onpointerdown={(event) => onpointerdown(event, r, 0)}
					{onmousedown}
					onclick={(event) => onclick(event, r, 0)}
					{ondblclick}
				>
					<span class="truncate">{name(rows[0])}</span>
					{#if editing?.field === field.id}
						{@render editor(field, value)}
					{/if}
				</div>
			{:else}
				<h2 class="min-w-0 truncate px-2 text-title font-semibold tight">
					{words.rows(rows.length)}
				</h2>
			{/if}
			<span class="flex-1"></span>
			<IconButton
				icon="x"
				label={common.close}
				class="max-sm:hidden"
				tooltip={false}
				onclick={onclose}
			/>
		</div>
		<div class="min-h-0 overflow-auto max-sm:flex-1 sm:scroll-pl-32">
			<table
				bind:this={grid}
				role="grid"
				tabindex={0}
				aria-label={words.rows(rows.length)}
				aria-activedescendant={headId}
				onfocus={() => head === null && select(0, 0)}
				class="w-max border-separate border-spacing-0 text-left text-cell tabular-nums outline-none select-none {focus}"
			>
				<tbody>
					{#each order.lines as { id }, r (id)}
						{@const field = lines[r]}
						<tr data-line={field.name} data-differs={merged[r] ? undefined : ''}>
							<th
								scope="row"
								class="sticky left-0 z-10 w-32 max-w-32 min-w-32 truncate border-r border-b border-r-rule-strong border-b-rule bg-band px-3 text-sm font-medium text-ink-3 max-sm:w-28 max-sm:max-w-28 max-sm:min-w-28"
							>
								{field.name}
							</th>
							{#if merged[r]}
								{@render cell(field, r, 0)}
							{:else}
								{#each rows as row, c (row.id)}
									{@render cell(field, r, c)}
								{/each}
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<div
			class="flex h-line shrink-0 items-center justify-end gap-2 overflow-x-auto border-t border-rule-strong px-3 text-sm whitespace-nowrap {figures.length >
				0 ||
			(editing !== null && size > 1)
				? ''
				: 'invisible'}"
		>
			{#if editing !== null && size > 1}
				<span>
					<b class="font-semibold">{keys('mod', '↵')}</b>
					<span class="text-ink-3">{words.fillsCells(size)}</span>
				</span>
			{:else}
				{#each figures as [label, text] (label)}
					<button
						type="button"
						class="flex h-6.5 items-center gap-1.5 rounded-box px-1.5 transition-colors motion hover:bg-button-hover pointer-coarse:h-9 {focus}"
						onmousedown={(event) => event.preventDefault()}
						onclick={() => copyFigure(text)}
					>
						<span class="text-ink-3">{label}</span>
						<b class="font-semibold tabular-nums">{text}</b>
					</button>
				{/each}
			{/if}
		</div>
	</div>
</Portal>

{#if imageCell !== null}
	<ImageCell
		{...imageCell}
		onclose={() => {
			imageCell = null;
			backToCells();
		}}
	/>
{/if}
{#if editing !== null && drawer !== null}
	{@const target = editing}
	{@const field = app.ws.field(target.field)}
	{#if field !== undefined}
		<Drawer
			open={true}
			title={field.name}
			onclose={() => {
				if (editing !== target) return;
				if (drawer === 'duration') settle(drawerValue);
				else editing = null;
			}}
		>
			{#if drawer === 'date'}
				<DatePanel
					{field}
					label={field.name}
					value={drawerValue}
					onchoose={(next) => settle(next)}
				/>
			{:else}
				<DurationInput
					{field}
					label={field.name}
					bind:value={drawerValue}
					onenter={() => settle(drawerValue)}
				/>
			{/if}
		</Drawer>
	{/if}
{/if}
