<script lang="ts">
	import { page } from '$app/state';
	import { mergeProps } from '#lib/ui/props.ts';
	import { flushSync, onDestroy, onMount, tick, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { fillColumn } from '#lib/client/autofill.svelte.ts';
	import { fresh, lightUp } from '#lib/client/assistant.svelte.ts';
	import { dropDraft, readDraft, writeDraft } from '#lib/client/drafts.ts';
	import { addedRow } from '#lib/client/events.ts';
	import type { Group } from '#lib/client/app.svelte.ts';
	import { beforeLeaving } from '#lib/client/leaving.ts';
	import { dropOffer, holdOffer, offerOf, offersHeld } from '#lib/client/offers.svelte.ts';
	import { caughtUp } from '#lib/client/sync.svelte.ts';
	import {
		affixes,
		bareText,
		currencyFor,
		currencyName,
		editText,
		formatNumber,
		formatValue,
		otherCurrency
	} from '#lib/client/format.ts';
	import { folding, gridJump } from '#lib/client/grid.svelte.ts';
	import { addImages, fetchLinks, fetchesLinks, linkedImages } from '#lib/client/images.svelte.ts';
	import { Outside, fillRow, pastNames } from '#lib/client/lookup.svelte.ts';
	import { clearSelection, selection } from '#lib/client/selection.svelte.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import {
		addField,
		deleteRecords,
		insertRows,
		reorder,
		updateRecord,
		updateRow,
		writeRows
	} from '#lib/core/actions.ts';
	import type {
		Change,
		FieldDef,
		FieldType,
		FilterConfig,
		GridConfig,
		Rec,
		Value,
		ViewDef
	} from '#lib/core/model.ts';
	import { wallTime } from '#lib/core/clock.ts';
	import { mapsUrl } from '#lib/core/lookup.ts';
	import type { Condition, Paint, Total } from '#lib/core/conditions.ts';
	import { kindOf, colorTest, totalsFor } from '#lib/core/conditions.ts';
	import { sameValue } from '#lib/core/entry.ts';
	import { CREATED, hasChoices, isDated, isNumeric, sortsOf } from '#lib/core/model.ts';
	import { duplicateField, duplicateRows } from '#lib/core/duplicate.ts';
	import { MAX_IMAGES, imageLinks, imagesOf, imagesValue } from '#lib/core/images.ts';
	import { nameTaken, numberedName } from '#lib/core/names.ts';
	import { MAX_CELL, currencyOf, freshValue, ratingScale } from '#lib/core/values.ts';
	import { fields as fieldWords } from '#lib/i18n/fields.ts';
	import { images as imageWords } from '#lib/i18n/images.ts';
	import { grid as words } from '#lib/i18n/grid.ts';
	import { names } from '#lib/i18n/names.ts';
	import { rules as ruleWords } from '#lib/i18n/rules.ts';
	import { views as viewWords } from '#lib/i18n/views.ts';
	import { common } from '#lib/i18n/common.ts';
	import Textarea from '#lib/ui/Textarea.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';
	import CalendarPopover from '#lib/ui/CalendarPopover.svelte';
	import Drawer from '#lib/ui/Drawer.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { nextChoice, rowTint, scaleStep } from '#lib/ui/colors.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { keys } from '#lib/ui/keys.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Rating from '#lib/ui/Rating.svelte';
	import { coverRules, focus } from '#lib/ui/styles.ts';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	import AddField from './AddField.svelte';
	import { typedIn } from './cell-limit.ts';
	import CellValue from './CellValue.svelte';
	import DatePanel from './DatePanel.svelte';
	import { dayPicked, durationStep } from './dates.ts';
	import DurationInput from './DurationInput.svelte';
	import FieldSheet from './FieldSheet.svelte';
	import type { Box } from './fill.ts';
	import { fillChanges, fillTarget } from './fill.ts';
	import { foldedGroups, setFolded } from './collapsed.svelte.ts';
	import FormulaEditor from './FormulaEditor.svelte';
	import ImageCell from './ImageCell.svelte';
	import { conditionText, formulaHits } from './rules.ts';
	import {
		cellReader,
		cellText,
		cellValue,
		columnTotals,
		clearChanges,
		copyText,
		fillSelection,
		fitWidth,
		gridLayout,
		gridRows,
		groupFieldOf,
		groupKey,
		groupLook,
		groupRows,
		groupValue,
		linkOptions,
		screenReading,
		parseTsv,
		pasteChanges,
		sampleRows,
		summarize,
		toHtml,
		toTsv
	} from './grid.ts';
	import { invalidText } from './invalid.ts';
	import type { GridLine, Paste, RowGroup } from './grid.ts';
	import type { ColumnAction } from './GridColumnMenu.svelte';
	import GridColumnMenu from './GridColumnMenu.svelte';
	import GridPicker from './GridPicker.svelte';
	import GridRowMenu from './GridRowMenu.svelte';
	import { newestFirst, rowLook } from './row-look.ts';
	import RowList, { type Section } from './RowList.svelte';
	import RowCompare from './RowCompare.svelte';
	import RowIndex, { type RowSaid } from './RowIndex.svelte';
	import RowSheet from './RowSheet.svelte';
	import { stampOf, stampText } from './stamp.ts';
	import type { Suggestion } from './Suggest.svelte';
	import SuggestList from './SuggestList.svelte';
	import CellOffer from './CellOffer.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Calcs from './Calcs.svelte';
	import { choiceOf, choose } from './wide-choice.svelte.ts';
	import {
		blank,
		blocksOf,
		dateLines,
		dateRuns,
		narrowed,
		noLayout,
		wideColumns,
		wideLayout,
		type Column,
		type Fold,
		type WideLayout
	} from './wide.ts';

	let { tableId, view }: { tableId: string; view: ViewDef } = $props();

	// Matches the first column's `left-14`.
	const NUMBER_WIDTH = 56;
	/** More side by side than a screen can hold are no longer compared. */
	const COMPARABLE = 12;
	const ADD_WIDTH = 48;
	const HIDDEN_WIDTH = 56;
	// Small tables stay whole in the DOM, so the browser's own find still reaches every row.
	const VIRTUAL_ABOVE = 100;
	const OVERSCAN = 16;
	// The window moves in steps so a scroll rarely touches the DOM twice for the same rows.
	const WINDOW_STEP = 8;
	const MIN_WIDTH = 48;
	const MAX_WIDTH = 800;
	const RESIZE_STEP = 16;
	const DRAG_START = 5;
	// On a phone the first column gives way to the columns scrolling beside it.
	const STICKY_SHARE = 0.4;
	const PHONE = 640;
	const LIT = 1_400;
	const BLANK = '';

	type Pos = { row: string; field: string; r: number };
	type Editing = {
		row: string;
		field: string;
		initial: string;
		typed: boolean;
		touch: boolean;
		/** What the cell held when the typing started. */
		over: Value;
		/** The text a page that died left, as it came back. */
		restored?: string;
	};

	let scroller = $state<HTMLElement>();
	let table = $state<HTMLTableElement>();
	let scrollTop = $state(0);
	let scrollLeft = $state(0);
	let viewHeight = $state(0);
	let viewWidth = $state(0);
	// app.css's [data-tall] rule makes a tall row this many base rows.
	const TALL_ROWS = 3;

	let headHeight = $state(34);
	const tall = $derived(view.config.tall === true);
	const rowHeight = $derived(tall ? headHeight * TALL_ROWS : headHeight);

	let anchor = $state.raw<Pos | null>(null);
	let head = $state.raw<Pos | null>(null);
	let focused = $state(false);
	let editing = $state.raw<Editing | null>(null);
	let draft = $state('');
	let seed = $state('');
	let query = $state('');
	// On touch a date or a duration is edited in a drawer, not in the cell.
	let drawer = $state<'date' | 'duration' | null>(null);
	let drawerValue = $state<Value>(null);
	let editorBox = $state<HTMLElement>();
	const uid = $props.id();
	const outside = new Outside();
	// The list opens on typing: a cell merely opened shows its value and nothing under it.
	let listOpen = $state(false);
	let suggestions = $state<SuggestList>();
	let activeSuggestion = $state<string>();

	$effect(() => {
		void editing;
		untrack(() => {
			listOpen = false;
			outside.clear();
		});
	});

	const named = $derived.by((): FieldDef | undefined => {
		void app.version;
		if (editing === null) return undefined;
		const field = app.ws.field(editing.field);
		return field?.type === 'text' && field.lookup !== null ? field : undefined;
	});
	const offered = $derived.by(() => {
		if (named === undefined || !listOpen) return [];
		const past = pastNames(named, draft);
		return outside.source === null ? past : [...past, outside.source];
	});

	function pickName(field: FieldDef, option: Suggestion): void {
		const target = editing;
		if (target === null) return;
		const found = option.found;
		if (found === undefined) {
			draft = option.key;
			commitDraft();
			return;
		}
		editing = null;
		const last = app.history.at(-1);
		const was = app.ws.live(target.row)?.data[field.id];
		const made = writeCell(target.row, field, found.title);
		const group = app.history.at(-1) === last ? null : (app.history.at(-1) ?? null);
		flushSync();
		if (made !== null) selectPos(made, field.id);
		if (!target.touch) table?.focus({ preventScroll: true });
		const rowId = made ?? target.row;
		if (rowId === BLANK) return;
		const label = target.row === BLANK ? words.rowAdded : words.cellChanged(field.name);
		void fillRow(group, label, rowId, field, found, was);
	}

	let rowOpen = $state(false);
	let rowId = $state<string | null>(null);
	let fieldOpen = $state(false);
	let fieldId = $state<string | null>(null);
	let preset = $state<{ name: string; type: FieldType; at?: number } | null>(null);
	let menuOpen = $state(false);
	let menuField = $state<string | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null);
	let liveFilter = $state<string | null>(null);
	let renaming = $state<string | null>(null);
	let renameDraft = $state('');
	let formulaEdit = $state.raw<{ field: string; anchor: HTMLElement; typed: string } | null>(null);
	let imageCell = $state.raw<{ row: string; field: FieldDef; edit: boolean } | null>(null);
	let insertAt = $state<number>();
	/** A column just added: its header is the name box, and no name takes it back. */
	let naming = $state.raw<{ field: string; group: number; at: number | undefined } | null>(null);
	let rowMenuOpen = $state(false);
	let point = $state({ x: 0, y: 0 });
	let pointAnchor = $state<HTMLElement | null>(null);
	let filling = $state.raw<Box | null>(null);

	let fitted = $state.raw<Record<string, number>>({});
	let fontsReady = $state(0);
	let resizing = $state.raw<{ field: string; width: number } | null>(null);
	let columnDrag = $state.raw<{ field: string; at: number } | null>(null);
	let ignoreHeaderClick = false;
	let fitContext: CanvasRenderingContext2D | null = null;
	let catcher = $state<HTMLTextAreaElement>();
	let catcherRelease: ReturnType<typeof setTimeout> | undefined;

	const seen = $derived.by(() => {
		void app.version;
		const hidden = new Set(view.config.hidden ?? []);
		return app.ws.fields(tableId).filter((field) => !hidden.has(field.id));
	});

	const hiddenFields = $derived.by(() => {
		void app.version;
		const hidden = new Set(view.config.hidden ?? []);
		return app.ws.fields(tableId).filter((field) => hidden.has(field.id));
	});
	const endWidth = $derived(ADD_WIDTH + (hiddenFields.length > 0 ? HIDDEN_WIDTH : 0));
	let hiddenMenu = $state(false);
	let hiddenAnchor = $state<HTMLElement | null>(null);

	function unhide(ids: string[]): void {
		const shown = new Set(ids);
		setConfig(
			{ hidden: (view.config.hidden ?? []).filter((id) => !shown.has(id)) },
			fieldWords.shown(ids.length)
		);
	}

	const computed = $derived.by(() => {
		void app.version;
		return app.computed(tableId);
	});

	const readCell = (row: Rec, field: FieldDef): Value | undefined =>
		cellValue(row, field, computed);

	let entered = $state.raw<string[]>([]);
	const entering = $derived(head !== null && (head.row === BLANK || entered.length > 0));
	$effect(() => {
		if (!entering) untrack(() => (entered = []));
	});

	// Worked out when the grid opens; from then on an edit only brings columns back.
	let known = { place: '', rows: 0, worked: false, layout: noLayout };
	const wideness = $derived.by((): WideLayout => {
		void app.version;
		const all = app.ws.rows(tableId);
		const place = `${tableId}:${view.id}`;
		const worked = computed.size > 0 || !seen.some((field) => field.type === 'formula');
		const opening = known.place !== place || known.rows === 0 || (worked && !known.worked);
		const layout = opening
			? wideLayout(seen, all, readCell, worked)
			: narrowed(
					known.layout,
					seen,
					entering ? all.filter((row) => !entered.includes(row.id)) : all,
					readCell,
					worked
				);
		known = { place, rows: all.length, worked, layout };
		return layout;
	});
	const choice = $derived(choiceOf(tableId));

	// A total or a scale is read in its own column.
	const held = $derived(
		new Set([
			...Object.keys(view.config.totals ?? {}),
			...(view.config.colors ?? []).flatMap((rule) => ('scale' in rule ? [rule.scale] : []))
		])
	);
	const lined = $derived(
		view.config.group ? undefined : dateLines(wideness, choice, sortsOf(view.config), held)
	);
	const lineFields = $derived(
		(lined?.members ?? []).flatMap((id) => seen.find((field) => field.id === id) ?? [])
	);
	const lineDate = $derived(lineFields.find((field) => field.id === lined?.lead));
	const lineSaid = $derived(
		lineFields.filter((field) => field !== lineDate && !held.has(field.id))
	);

	const columns = $derived(
		wide.current
			? wideColumns(seen, wideness, choice, held, lined)
			: seen.map((field): Column => ({ field }))
	);
	const fields = $derived(columns.map((column) => column.field));

	const folds = $derived(wideness.folds.length + wideness.same.length + wideness.empty.length > 0);
	$effect(() => {
		const table = folds && wide.current ? tableId : null;
		untrack(() => (folding.table = table));
		return () => (folding.table = null);
	});

	const allRows = $derived.by(() => {
		void app.version;
		return app.ws.rows(tableId);
	});

	const older = $derived(allRows.filter((row) => !entered.includes(row.id)));
	const newer = $derived(allRows.filter((row) => entered.includes(row.id)));

	const differs = (field: FieldDef, from: Rec, row: Rec): boolean =>
		JSON.stringify(readCell(row, field) ?? null) !== JSON.stringify(readCell(from, field) ?? null);

	const onceSaid = $derived.by(() => {
		if (choice.plain) return { same: [], empty: [], others: false };
		const left = (ids: string[]): FieldDef[] =>
			seen.filter(
				(field) => ids.includes(field.id) && !choice.kept.includes(field.id) && !held.has(field.id)
			);
		const same = left(wideness.same);
		const empty = left(wideness.empty).filter((field) =>
			newer.every((row) => blank(readCell(row, field)))
		);
		const others =
			older.length > 0 && same.some((field) => newer.some((row) => differs(field, older[0], row)));
		return { same, empty, others };
	});

	const pairOf = (fold: Fold | undefined): FieldDef[] =>
		(fold?.pair ?? []).flatMap((id) => seen.find((field) => field.id === id) ?? []);

	const columnName = ({ field, fold }: Column): string =>
		fold?.pair === undefined
			? field.name
			: pairOf(fold)
					.map((factor) => factor.name)
					.join(' × ');

	const hiddenIn = ({ field, fold }: Column): string[] =>
		seen
			.filter(
				(other) =>
					fold?.members.includes(other.id) &&
					other.id !== field.id &&
					!fold.pair?.includes(other.id)
			)
			.map((other) => other.name);

	function pairText(row: Rec, column: Column): { factors: string; total: string } | null {
		const factors = pairOf(column.fold);
		if (factors.length < 2 || factors.some((field) => blank(row.data[field.id]))) return null;
		return {
			factors: factors.map((field) => cellText(app.ws, field, row.data[field.id])).join(' × '),
			total: cellText(app.ws, column.field, readCell(row, column.field))
		};
	}

	const without = (ids: string[], id: string): string[] => ids.filter((other) => other !== id);

	function spread(fold: Fold): void {
		choose(tableId, { open: [...without(choice.open, fold.lead), fold.lead] });
	}

	let picked = $state<string[]>([]);
	/** Ticking rows on a phone, from a row's menu until they are compared. */
	let ticking = $state(false);
	let comparing = $state(false);
	/** Whether the open row stands beside the list; settled as it opens. */
	let beside = $state(false);

	const compared = $derived(
		picked.flatMap((id) => {
			void app.version;
			return app.ws.live(id) ?? [];
		})
	);
	const blocks = $derived(blocksOf(seen, wideness));
	const stands = $derived(folds && wide.current && !choice.plain);
	const desk = $derived(wide.current && rowOpen && beside);

	let stood = false;
	$effect(() => {
		const now = desk;
		untrack(() => {
			// Back in the list, the row last read is the one selected.
			if (stood && !now && rowId !== null && rowIndex.has(rowId)) {
				selectPos(rowId, fields[0].id);
				table?.focus({ preventScroll: true });
			}
			stood = now;
		});
	});

	function openRow(id: string | null): void {
		if (id === null) return;
		beside = stands;
		comparing = false;
		picked = [];
		rowId = id;
		rowOpen = true;
	}

	function pick(id: string): void {
		const reading = picked.length === 0 && desk && rowId !== null && rowId !== id;
		const from = reading && rowId !== null ? [rowId] : picked;
		picked = from.includes(id) ? without(from, id) : [...from, id];
		if (picked.length === 0) comparing = false;
		// Ticked beside an open row, two rows are compared at once.
		if (desk && picked.length > 1) {
			rowOpen = false;
			comparing = true;
		}
	}

	function stopComparing(): void {
		comparing = false;
		ticking = false;
		picked = [];
	}

	function tickRange(): void {
		picked = [...new Set([...picked, ...rangeRows().map((row) => row.id)])];
		if (!wide.current) ticking = true;
	}

	const look = $derived(
		desk || comparing || !wide.current
			? rowLook(
					seen.filter((field) => !unsaid.has(field.id)),
					allRows,
					computed
				)
			: null
	);
	const product = $derived(
		choice.plain ? undefined : wideness.folds.find((fold) => fold.pair !== undefined)
	);
	const productText = $derived.by(() => {
		const field = seen.find((item) => item.id === product?.lead);
		return field === undefined ? null : (row: Rec) => pairText(row, { field, fold: product });
	});

	function said(row: Rec): RowSaid {
		const title = look?.title;
		const text = (field: FieldDef): string => cellText(app.ws, field, readCell(row, field));
		const about = (look?.values ?? [])
			.filter((field) => !product?.members.includes(field.id))
			.filter((field) => field.type !== 'check' && !blank(readCell(row, field)))
			.map((field) =>
				field.type === 'number' || field.type === 'formula' || field.type === 'rating'
					? `${field.name} ${text(field)}`
					: text(field)
			);
		if (lineDate !== undefined) about.unshift(text(lineDate));
		return {
			name: (title === undefined ? '' : text(title)) || viewWords.untitled,
			about: about.slice(0, 2).join(', '),
			figure: productText?.(row)?.factors ?? ''
		};
	}

	/** What the rows leave to the lines above them. */
	const unsaid = $derived(
		new Set([
			...onceSaid.same.map((field) => field.id),
			...onceSaid.empty.map((field) => field.id),
			...(lined?.members ?? []),
			...(product?.members ?? [])
		])
	);

	let lit = $state<string | null>(null);
	let litFor: ReturnType<typeof setTimeout> | undefined;

	/** A column wherever it is said, brought back in the grid and into sight. */
	function showColumn(id: string): void {
		commitDraft({ leaving: true });
		if (!fields.some((field) => field.id === id)) {
			const fold = wideness.folds.find((item) => item.members.includes(id));
			if (fold !== undefined) spread(fold);
			else choose(tableId, { kept: [...choice.kept, id] });
			flushSync();
		}
		const at = fields.findIndex((field) => field.id === id);
		if (at === -1 || scroller === undefined) return;
		const room = scroller.clientWidth - stickyEnd;
		if (at > 0) scroller.scrollLeft = lefts[at] - stickyEnd - Math.max(0, (room - widths[at]) / 2);
		lit = id;
		clearTimeout(litFor);
		litFor = setTimeout(() => (lit = null), LIT);
	}

	const adds = $derived.by(() => {
		void app.version;
		return app.canAddRows(tableId);
	});

	// Fields whose values this device may not write: a source fills them.
	const locked = $derived.by(() => {
		void app.version;
		return app.lockedFields(tableId);
	});

	const readOnly = $derived(app.readOnly);

	/** A published page has no shell around it to search from. */
	const inApp = $derived(page.route.id?.startsWith('/app') === true);

	const owned = $derived.by(() => {
		void app.version;
		return app.owns(tableId);
	});
	const edits = $derived.by(() => {
		void app.version;
		return app.edits(tableId);
	});

	const writable = (row: Rec | undefined, field: FieldDef): boolean =>
		(row !== undefined || adds) && !locked.has(field.id);

	const config = $derived.by((): GridConfig & FilterConfig =>
		liveFilter === null || menuField === null
			? view.config
			: { ...view.config, filters: quickFiltered(menuField, liveFilter) }
	);

	const hits = $derived.by(() => {
		void app.version;
		return formulaHits((stored) => app.formulaPreview(tableId, stored));
	});

	// Every row the filters keep, folded groups included: what totals and colour scales count.
	const shown = $derived.by(() => {
		void app.version;
		return gridRows(app.ws, tableId, config, computed, hits);
	});

	const groupField = $derived.by(() => {
		void app.version;
		return groupFieldOf(app.ws, tableId, view.config);
	});

	const groups = $derived(
		groupField === undefined ? null : groupRows(app.ws, groupField, shown, config, computed)
	);

	const folded = $derived(
		groupField === undefined ? new Set<string>() : foldedGroups(view.id, groupField.id)
	);

	function toggleGroup(key: string): void {
		if (groupField === undefined) return;
		const next = new Set(folded);
		if (!next.delete(key)) {
			next.add(key);
			const inside = groups?.find((group) => group.key === key)?.rows ?? [];
			if (inside.some((row) => row.id === head?.row || row.id === anchor?.row)) {
				head = null;
				anchor = null;
			}
		}
		setFolded(view.id, groupField.id, [...next]);
	}

	/** A new row opens its folded group rather than vanish into it. */
	function unfoldFor(id: string): void {
		const row = app.ws.live(id);
		if (groupField === undefined || row?.kind !== 'row') return;
		const key = groupKey(groupValue(groupField, cellValue(row, groupField, app.computed(tableId))));
		if (folded.has(key)) toggleGroup(key);
	}

	// The rows a person reaches: selection, paste, fill and find never touch a folded one.
	const rows = $derived(
		groups === null ? shown : groups.flatMap((group) => (folded.has(group.key) ? [] : group.rows))
	);

	const lines = $derived.by((): GridLine[] => {
		if (groups === null) {
			const starts = lineDate === undefined ? null : new Set(dateRuns(rows, lineDate, readCell));
			return rows.flatMap((_, row): GridLine[] =>
				starts?.has(row) ? [{ day: row }, { row }] : [{ row }]
			);
		}
		const out: GridLine[] = [];
		let row = 0;
		groups.forEach((group, at) => {
			out.push({ group: at });
			if (folded.has(group.key)) return;
			for (let i = 0; i < group.rows.length; i += 1) out.push({ row: row++ });
		});
		return out;
	});

	const layout = $derived(gridLayout(lines, adds, { head: headHeight, row: rowHeight }));

	const subtotals = $derived(
		groups === null || view.config.totals === undefined
			? null
			: groups.map((group) => columnTotals(group.rows, seen, view.config.totals ?? {}, computed))
	);

	const rowIndex = $derived(new Map(rows.map((row, index) => [row.id, index])));

	// A published view's sort is not sent: its rows arrive already in order.
	const sections = $derived.by((): Section[] => {
		if (wide.current) return [];
		void app.version;
		const text = needle.trim().toLocaleLowerCase();
		const found = (list: Rec[]): Rec[] => {
			const kept =
				text === ''
					? list
					: list.filter((row) =>
							seen.some((field) =>
								cellText(app.ws, field, cellValue(row, field, computed))
									.toLocaleLowerCase()
									.includes(text)
							)
						);
			return readOnly || sortsOf(view.config).length > 0 ? kept : newestFirst(kept, seen, computed);
		};
		if (groups === null) {
			const list = found(rows);
			if (lineDate === undefined) return [{ group: null, folded: false, rows: list }];
			const starts = dateRuns(list, lineDate, readCell);
			return starts.map((from, at) => ({
				group: null,
				day: list[from],
				folded: false,
				rows: list.slice(from, starts[at + 1])
			}));
		}
		return groups.map((group) => ({
			group,
			folded: folded.has(group.key),
			rows: found(group.rows)
		}));
	});
	const order = $derived(
		wide.current
			? rows.map((row) => row.id)
			: sections.flatMap((section) => (section.folded ? [] : section.rows.map((row) => row.id)))
	);

	const paintOf = $derived.by((): ((row: Rec) => Paint) | null => {
		void app.version;
		const rules = view.config.colors ?? [];
		if (rules.length === 0) return null;
		return colorTest(
			new Map(seen.map((field) => [field.id, field])),
			rules,
			(row, field) => cellValue(row, field, computed),
			screenReading(app.ws),
			hits,
			shown
		);
	});

	const totals = $derived(columnTotals(shown, seen, view.config.totals ?? {}, computed));
	const totalled = $derived(totals.size > 0);
	// Fits follow `totals`, so that a tick never moves a column.
	const figures = $derived(
		picked.length === 0
			? totals
			: columnTotals(
					shown.filter((row) => picked.includes(row.id)),
					seen,
					view.config.totals ?? {},
					computed
				)
	);

	let totalOpen = $state(false);
	let totalAnchor = $state<HTMLElement | null>(null);
	let totalField = $state<string | null>(null);

	function setTotal(fieldId: string, total: Total | null): void {
		const next = { ...view.config.totals };
		if (total === null) delete next[fieldId];
		else next[fieldId] = total;
		setConfig({ totals: next }, ruleWords.totalChanged);
	}

	const paints = $derived(
		paintOf === null ? null : new Map(rows.map((row) => [row.id, paintOf(row)]))
	);

	function cellPaint(row: Rec | null, field: FieldDef): string | undefined {
		const paint = row === null ? undefined : paints?.get(row.id);
		if (paint === undefined) return undefined;
		const scale = paint.scales.get(field.id);
		if (scale !== undefined) return scaleStep(scale.color, scale.step);
		return paint.color === null ? undefined : rowTint(paint.color);
	}
	const fieldIndex = $derived(new Map(fields.map((field, index) => [field.id, index])));

	const filters = $derived(config.filters ?? []);

	/** The column menu's text box edits its field's `contains` condition, the others kept. */
	function quickFiltered(field: string, text: string): Condition[] {
		const saved = view.config.filters ?? [];
		const at = saved.findIndex((item) => item.field === field && item.op === 'contains');
		const next = text.trim() === '' ? null : { field, op: 'contains' as const, value: text };
		if (at === -1) return next === null ? saved : [...saved, next];
		return next === null ? saved.toSpliced(at, 1) : saved.with(at, next);
	}

	function quickText(field: string | null): string {
		const found = (view.config.filters ?? []).find(
			(item) => item.field === field && item.op === 'contains'
		);
		return typeof found?.value === 'string' ? found.value : '';
	}

	function widthOf(field: FieldDef, index: number): number {
		if (resizing?.field === field.id) return resizing.width;
		const column = columns[index];
		const marked = column.fold !== undefined;
		const fit = fitted[marked ? foldedFit(column) : field.id] ?? 160;
		const saved = view.config.widths?.[field.id];
		// A width set when the column held one figure would cut the three it now says.
		const width = column.fold?.pair === undefined ? (saved ?? fit) : Math.max(saved ?? 0, fit);
		return index === 0 && viewWidth > 0 && viewWidth < PHONE
			? Math.min(width, Math.round(viewWidth * STICKY_SHARE))
			: width;
	}

	const foldedFit = ({ field, fold }: Column): string =>
		`${field.id}:${fold?.pair ? 'pair' : 'fold'}`;

	// Columns nobody sized share what the window has left, each as wide as what it holds.
	const widths = $derived.by(() => {
		const natural = fields.map((field, index) => widthOf(field, index));
		const set = fields.map(
			(field) => resizing?.field === field.id || view.config.widths?.[field.id] !== undefined
		);
		const sum = (sized: boolean): number =>
			natural.reduce((all, width, at) => (set[at] === sized ? all + width : all), 0);
		const free = sum(false);
		let room = viewWidth - NUMBER_WIDTH - endWidth - sum(true);
		if (free === 0 || room <= free) return natural;
		const share = room / free;
		const last = set.lastIndexOf(false);
		return natural.map((width, at) => {
			if (set[at]) return width;
			const wider = at === last ? room : Math.floor(width * share);
			room -= wider;
			return wider;
		});
	});

	const lefts = $derived.by(() => {
		const out = [NUMBER_WIDTH];
		for (const width of widths) out.push((out.at(-1) as number) + width);
		return out;
	});

	const stickyEnd = $derived(lefts[Math.min(1, fields.length)]);

	// The window. `start` and `end` are numbers so a scroll inside one step reaches nothing below them.
	const total = $derived(layout.count);
	const start = $derived.by(() => {
		if (total <= VIRTUAL_ABOVE) return 0;
		const first = layout.lineAt(scrollTop) - OVERSCAN;
		return Math.max(0, Math.floor(first / WINDOW_STEP) * WINDOW_STEP);
	});
	const end = $derived.by(() => {
		if (total <= VIRTUAL_ABOVE) return total;
		const last = layout.lineAt(scrollTop + viewHeight) + 1 + OVERSCAN;
		return Math.min(total, Math.ceil(last / WINDOW_STEP) * WINDOW_STEP);
	});
	const visible = $derived(lines.slice(start, Math.min(end, lines.length)));
	// The date of the first rows drawn, its own line left above them.
	const dayAbove = $derived.by(() => {
		if (start === 0 || lined === undefined) return undefined;
		const first = lines[start];
		if (first !== undefined && 'day' in first) return undefined;
		const above = lines.findLast((line, at) => at < start && 'day' in line);
		return above !== undefined && 'day' in above ? above.day : undefined;
	});
	const showBlank = $derived(adds && end === total);

	function rowOf(pos: Pos): number {
		return pos.row === BLANK
			? rows.length
			: (rowIndex.get(pos.row) ?? Math.min(pos.r, rows.length));
	}

	function colOf(pos: Pos): number {
		return fieldIndex.get(pos.field) ?? 0;
	}

	const headRow = $derived(head === null ? -1 : rowOf(head));
	const blankOpen = $derived(headRow === rows.length || editing?.row === BLANK);
	const headCol = $derived(head === null ? -1 : colOf(head));
	const saidLine = $derived(onceSaid.same.length + onceSaid.empty.length > 0);
	// What stays above the rows while they scroll: the names, and the line said once.
	const headRoom = $derived(saidLine ? headHeight * 2 : headHeight);
	const anchorRow = $derived(anchor === null ? -1 : rowOf(anchor));
	const anchorCol = $derived(anchor === null ? -1 : colOf(anchor));
	const top = $derived(Math.min(anchorRow, headRow));
	const bottom = $derived(Math.max(anchorRow, headRow));
	const left = $derived(Math.min(anchorCol, headCol));
	const right = $derived(Math.max(anchorCol, headCol));
	const isRange = $derived(top !== bottom || left !== right);

	const summary = $derived(
		isRange && editing === null
			? summarize(
					rows.slice(Math.max(0, top), Math.min(rows.length, bottom + 1)),
					fields.slice(Math.max(0, left), right + 1),
					computed
				)
			: null
	);

	const filled = $derived(
		editing !== null && isRange
			? (bottom - top + 1) *
					fields
						.slice(left, right + 1)
						.filter(
							(field) => field.type !== 'formula' && field.type !== 'image' && !locked.has(field.id)
						).length
			: 0
	);
	let outerHeight = $state(0);

	function deleteTicked(): void {
		applyWithUndo(deleteRecords(app.ws, picked), words.rowDeleted(picked.length));
		stopComparing();
	}

	const cellId = (r: number, c: number): string => `grid-cell-${r}-${c}`;

	onMount(() => {
		void document.fonts.ready.then(() => (fontsReady += 1));
	});

	// A fit follows the data only until someone starts working in the grid: after that a column never moves on its own.
	$effect.pre(() => {
		void fontsReady;
		const current = allRows;
		const list = seen;
		const marked = columns.filter((column) => column.fold);
		untrack(() => {
			const measure = fitMeasure();
			if (measure === null) return;
			const sample = sampleRows(current);
			let next = fitted;
			for (const field of list) {
				if (head === null || next[field.id] === undefined) {
					const width = fitOf(field, sample, measure);
					if (next[field.id] !== width) next = { ...next, [field.id]: width };
				}
			}
			for (const column of marked) {
				const key = foldedFit(column);
				if (head !== null && next[key] !== undefined) continue;
				const width = fitFolded(column, sample, measure);
				if (next[key] !== width) next = { ...next, [key]: width };
			}
			fitted = next;
		});
	});

	$effect(() => {
		void viewWidth;
		const styles = getComputedStyle(document.documentElement);
		headHeight = parseFloat(styles.getPropertyValue('--line')) || headHeight;
	});

	$effect(() => {
		const jump = gridJump.blankRow;
		if (jump !== 0) {
			untrack(() => {
				gridJump.blankRow = 0;
				if (adds) openBlank();
			});
		}
	});

	function openBlank(): void {
		if (!wide.current) {
			rowId = null;
			beside = false;
			rowOpen = true;
			return;
		}
		const first = fields.findIndex((field) => field.type !== 'formula');
		select(rows.length, Math.max(0, first));
		table?.focus({ preventScroll: true });
	}

	$effect(() => {
		const jump = gridJump.reveal;
		if (jump === null || jump.table !== tableId) return;
		if (wide.current && scroller === undefined) return;
		untrack(() => {
			gridJump.reveal = null;
			const { field, row } = jump;
			if (wide.current) {
				showColumn(field);
				const c = fieldIndex.get(field) ?? 0;
				if (row !== undefined) select(rowIndex.get(row) ?? 0, c);
				else if (rows.length > 0) {
					select(rows.length - 1, c);
					select(0, c, true);
				}
				table?.focus({ preventScroll: true });
			}
			if (row !== undefined) lightUp([row]);
		});
	});

	function openFieldMenu(id: string): void {
		menuField = id;
		menuAnchor = panel ?? null;
		menuOpen = true;
	}

	function openListMenu(id: string): void {
		if (readOnly) return;
		select(rowIndex.get(id) ?? 0, 0);
		rowMenuOpen = true;
	}

	$effect(() => {
		if (!rowMenuOpen && !wide.current) untrack(() => (head = anchor = null));
	});

	$effect(() => {
		if (!menuOpen) untrack(settleFilter);
	});

	$effect(() => {
		const ids = head === null ? [] : rows.slice(Math.max(0, top), bottom + 1).map((row) => row.id);
		untrack(() => {
			selection.table = tableId;
			selection.rows = ids;
			selection.fields =
				head === null ? [] : fields.slice(left, right + 1).map((field) => field.id);
		});
	});

	onDestroy(clearSelection);

	$effect(() => {
		// A row added by hand is left where it falls: the next one is being typed.
		const id = [...fresh.keys()].find(
			(candidate) => fresh.get(candidate) === 'written' && rowIndex.has(candidate)
		);
		if (id !== undefined) untrack(() => reveal(rowIndex.get(id) as number, 0));
	});

	function onscroll(): void {
		if (scroller === undefined) return;
		scrollTop = scroller.scrollTop;
		scrollLeft = scroller.scrollLeft;
		const target = editing;
		if (target === null) return;
		const r = target.row === BLANK ? rows.length : rowIndex.get(target.row);
		// A row scrolled far enough away leaves the DOM, and its editor with it.
		if (r === undefined || layout.lineOf(r) < start || layout.lineOf(r) >= end) {
			const type = app.ws.field(target.field)?.type;
			if (type === 'choice' || type === 'choices' || type === 'link') editing = null;
			else commitDraft({ leaving: true });
		}
	}

	function fitMeasure(): {
		body: (text: string) => number;
		header: (text: string) => number;
	} | null {
		fitContext ??= document.createElement('canvas').getContext('2d');
		const context = fitContext;
		if (context === null) return null;
		const styles = getComputedStyle(document.body);
		const root = getComputedStyle(document.documentElement);
		const family = styles.fontFamily;
		const bodyFont = `${styles.fontSize} ${family}`;
		const headerFont = `500 ${root.getPropertyValue('--text-sm')} ${family}`;
		return {
			body: (text) => {
				context.font = bodyFont;
				return context.measureText(text).width;
			},
			header: (text) => {
				context.font = headerFont;
				return context.measureText(text).width;
			}
		};
	}

	function fitOf(
		field: FieldDef,
		sample: Rec[],
		measure: { body: (text: string) => number; header: (text: string) => number }
	): number {
		const total = view.config.totals?.[field.id];
		const figure = totals.get(field.id);
		return fitWidth(
			field,
			sample.map((row) => cellText(app.ws, field, cellValue(row, field, computed))),
			measure,
			total === undefined || figure === undefined ? [] : [ruleWords.totals[total], String(figure)]
		);
	}

	function fitFolded(
		column: Column,
		sample: Rec[],
		measure: { body: (text: string) => number; header: (text: string) => number }
	): number {
		const names = hiddenIn(column).join(', ');
		const after = names === '' ? 0 : measure.header(names) + 16;
		const chipped = { ...measure, header: (text: string) => measure.header(text) + after };
		if (column.fold?.pair === undefined) return fitOf(column.field, sample, chipped);
		const texts = sample.map((row) => {
			const said = pairText(row, column);
			return said === null ? '' : `${said.factors} = ${said.total}`;
		});
		return fitWidth({ ...column.field, name: columnName(column) }, texts, chipped);
	}

	const quietly = (changes: Change[], label: string): unknown => app.apply(changes, label);

	function setConfig(
		patch: Partial<GridConfig & FilterConfig>,
		label: string,
		apply: (changes: Change[], label: string) => unknown = applyWithUndo
	): void {
		const next = JSON.parse(JSON.stringify({ ...view.config, ...patch })) as Value;
		apply(updateRecord(app.ws, view.id, { config: next }), label);
	}

	function posAt(r: number, c: number): Pos {
		return {
			row: rows[r]?.id ?? BLANK,
			field: fields[c]?.id ?? '',
			r
		};
	}

	function reveal(r: number, c: number): void {
		if (scroller === undefined) return;
		const y = headRoom + layout.yOf(r);
		const height = scroller.clientHeight - (totalled || isRange ? headHeight : 0);
		const under = headRoom + (lined === undefined ? 0 : headHeight);
		if (y < scroller.scrollTop + under) {
			scroller.scrollTop = lined === undefined ? layout.revealTop(r) : y - under;
		} else if (y + rowHeight > scroller.scrollTop + height) {
			scroller.scrollTop = y + rowHeight - height;
		}
		if (c > 0) {
			const from = lefts[c];
			const to = lefts[c + 1];
			if (from < scroller.scrollLeft + stickyEnd) {
				scroller.scrollLeft = from - stickyEnd;
			} else if (to > scroller.scrollLeft + scroller.clientWidth) {
				scroller.scrollLeft = to - scroller.clientWidth;
			}
		}
		// The scroll event comes a frame later, and an editor may need this row now.
		scrollTop = scroller.scrollTop;
		scrollLeft = scroller.scrollLeft;
	}

	function select(r: number, c: number, extend = false): void {
		if (fields.length === 0) return;
		const limit = (extend && anchor?.row !== BLANK) || !adds ? rows.length - 1 : rows.length;
		const row = Math.max(0, Math.min(limit, r));
		const col = Math.max(0, Math.min(fields.length - 1, c));
		head = posAt(row, col);
		if (!extend || anchor === null) anchor = head;
		reveal(row, col);
	}

	function selectPos(row: string, field: string): void {
		const r = row === BLANK ? rows.length : (rowIndex.get(row) ?? rows.length);
		const c = fieldIndex.get(field) ?? 0;
		select(r, c);
	}

	function todayDates(): Record<string, Value> {
		return Object.fromEntries(
			app.ws
				.fields(tableId)
				.filter((field) => isDated(field.type))
				.map((field) => [field.id, freshValue(field)])
		);
	}

	/** What the row's date line says, that a row added under it takes. */
	const lineOf = (row: Rec): Record<string, Value> =>
		Object.fromEntries(
			lineFields
				.filter((field) => !locked.has(field.id) && field.type !== 'formula')
				.map((field) => [field.id, row.data[field.id] ?? null])
		);

	function todayLine(): Record<string, Value> {
		if (lineDate === undefined) return {};
		const { id } = lineDate;
		const today = freshValue(lineDate);
		const row = allRows.find((candidate) => candidate.data[id] === today);
		return row === undefined ? {} : lineOf(row);
	}

	function newChoiceChanges(field: FieldDef, value: Value): Change[] {
		const names = Array.isArray(value) ? value : [value];
		const fresh = names.filter(
			(name): name is string =>
				typeof name === 'string' && !field.choices.some((choice) => choice.name === name)
		);
		if (!hasChoices(field.type) || fresh.length === 0) {
			return [];
		}
		const choices = fresh.reduce((list, name) => [...list, nextChoice(list, name)], field.choices);
		return updateRecord(app.ws, field.id, {
			choices: choices.map((choice) => ({ name: choice.name, color: choice.color }))
		});
	}

	/** A typed cell applies quietly where Ctrl+Z is at hand; a touch screen has only the toast's Undo. */
	function applyCell(changes: Change[], label: string): Group | null {
		return matchMedia('(pointer: coarse)').matches
			? applyWithUndo(changes, label)
			: app.apply(changes, label);
	}

	/** The id of the row this made, when it wrote into the blank row. */
	function writeCell(rowKey: string, field: FieldDef, value: Value): string | null {
		const extra = newChoiceChanges(field, value);
		if (rowKey === BLANK) {
			if (value === null) return null;
			const made = insertRows(app.ws, tableId, [
				{ ...todayDates(), ...todayLine(), [field.id]: value }
			]);
			const group = app.apply([...extra, ...made.changes], words.rowAdded);
			addedRow('grid', made.ids[0], group?.id);
			entered = [...entered, made.ids[0]];
			unfoldFor(made.ids[0]);
			lightUp(made.ids);
			return made.ids[0];
		}
		const row = app.ws.live(rowKey);
		if (row !== undefined && JSON.stringify(row.data[field.id] ?? null) !== JSON.stringify(value)) {
			applyCell(
				[...extra, ...updateRow(app.ws, rowKey, { [field.id]: value })],
				words.cellChanged(field.name)
			);
		}
		return null;
	}

	function settle(
		target: Editing,
		value: Value | undefined,
		down: number,
		across: number,
		leaving: boolean
	): void {
		const field = app.ws.field(target.field);
		const r = target.row === BLANK ? rows.length : (rowIndex.get(target.row) ?? rows.length);
		const c = fieldIndex.get(target.field) ?? 0;
		let nextRow = r + down;
		let nextCol = c + across;
		if (nextCol >= fields.length) {
			nextCol = 0;
			nextRow += 1;
		} else if (nextCol < 0) {
			nextCol = fields.length - 1;
			nextRow -= 1;
		}
		const nextKey = nextRow === r || nextRow < 0 ? target.row : (rows[nextRow]?.id ?? BLANK);

		editing = null;
		const created =
			field === undefined || value === undefined ? null : writeCell(target.row, field, value);
		flushSync();

		if (down !== 0 || across !== 0) {
			selectPos(
				nextKey === BLANK && nextRow === r && created !== null ? created : nextKey,
				fields[nextCol]?.id ?? ''
			);
		}
		if (leaving) return;
		if (!target.touch) {
			table?.focus({ preventScroll: true });
		} else if (down !== 0 && nextKey !== BLANK && nextKey !== target.row) {
			// Opened before the old editor's blur lands, so the keyboard stays up in this field's mode.
			beginEdit(undefined, true);
		}
	}

	const PICKED = new Set(['choice', 'choices', 'link']);

	const picking = (target: Editing): boolean => PICKED.has(app.ws.field(target.field)?.type ?? '');

	function readable(field: FieldDef, text: string): boolean {
		if (field.type === 'currency' && otherCurrency(text, currencyOf(field))) return false;
		return cellReader(app.ws)(field, text) !== undefined;
	}

	function onfieldblur(event: FocusEvent): void {
		const field = editing === null ? undefined : app.ws.field(editing.field);
		// The window lost focus, not the cell: text that is not a value yet keeps its editor.
		if (document.activeElement === event.currentTarget && field && !readable(field, draft)) return;
		commitDraft({ leaving: true });
	}

	function commitForLeaving(): void {
		const target = editing;
		if (target === null) return;
		const field = app.ws.field(target.field);
		if (drawer === 'duration') {
			// Untouched, the drawer's value may be older than the cell's by now.
			if (field === undefined || editText(field, drawerValue) === target.initial) return;
			keepDuration(target);
		} else {
			if (drawer !== null || picking(target)) return;
			// What is not a value stays a draft.
			if (field !== undefined && draft !== target.initial && !readable(field, draft)) return;
			commitDraft({ leaving: true });
		}
		// Now, not in the effect: a row this just added must not be typed back in at the next load.
		if (editing === null) dropDraft(draftKey);
	}

	type CellDraft = { row: string; field: string; text: string; over?: Value };

	const draftKey = $derived(`grid.${tableId}`);
	let heldDraft: string | null = null;

	$effect(() => {
		const target = editing;
		const text = target === null ? '' : picking(target) ? query : draft;
		if (target !== null && text !== (picking(target) ? '' : target.initial)) {
			heldDraft = draftKey;
			const { row, field, over } = target;
			writeDraft(draftKey, { row, field, text, over } satisfies CellDraft);
		} else if (heldDraft !== null) {
			dropDraft(heldDraft);
			heldDraft = null;
		}
	});

	// A draft left by a page that died, not yet back on screen.
	let pending = true;

	const heldIn = (row: string, field: string): Value => app.ws.live(row)?.data[field] ?? null;

	function movedSince(target: Editing): boolean {
		if (target.row === BLANK || app.ws.live(target.row) === undefined) return false;
		return !sameValue(heldIn(target.row, target.field), target.over);
	}

	/** Typed text the cell no longer takes by itself waits beside it, unless the cell already says it. */
	function setAside(row: string, fieldId: string, text: string): void {
		const field = app.ws.field(fieldId);
		const record = app.ws.live(row);
		if (field === undefined || record === undefined || text === initialDraft(field, record)) return;
		holdOffer(row, fieldId, { text });
	}

	/** The cell that was being typed into when the page went comes back in its editor. */
	function restoreDraft(): void {
		const stored = readDraft<CellDraft>(draftKey);
		if (!pending || stored === null) return;
		const r = stored.row === BLANK ? (adds ? rows.length : undefined) : rowIndex.get(stored.row);
		const c = fieldIndex.get(stored.field);
		if (r === undefined || c === undefined) return;
		pending = false;
		select(r, c);
		flushSync();
		const over = stored.over ?? null;
		// A picker writes nothing until something in it is picked.
		const typed = !PICKED.has(fields[c].type);
		if (typed && stored.row !== BLANK && !sameValue(heldIn(stored.row, stored.field), over)) {
			setAside(stored.row, stored.field, stored.text);
			dropDraft(draftKey);
			return;
		}
		beginEdit(stored.text);
		if (editing === null) return;
		// The cell already holds it: nothing would ever drop the draft.
		if (editing.initial === stored.text) dropDraft(draftKey);
		editing = { ...editing, typed: false, ...(typed && { restored: stored.text, over }) };
	}

	/** A new edit takes the draft's place: what the old one held is offered instead. */
	function parkDraft(): void {
		if (!pending) return;
		pending = false;
		const stored = readDraft<CellDraft>(draftKey);
		if (stored !== null && stored.row !== BLANK) setAside(stored.row, stored.field, stored.text);
	}

	// Not before the server has been asked: the cell may have changed on another device.
	$effect(() => {
		if (!pending || !app.ready) return;
		if (readDraft<CellDraft>(draftKey)?.row !== BLANK && !caughtUp()) return;
		untrack(() => void tick().then(restoreDraft));
	});

	// A newer value that arrives under a restored editor nothing was typed in takes the cell back.
	$effect(() => {
		void app.version;
		untrack(() => {
			const target = editing;
			if (target?.restored === undefined || draft !== target.restored || !movedSince(target))
				return;
			editing = null;
			setAside(target.row, target.field, target.restored);
		});
	});

	function takeOffer(row: string, field: FieldDef): void {
		const offer = offerOf(row, field.id);
		const record = app.ws.live(row);
		if (offer === null || record === undefined || !writable(record, field)) return;
		let value = offer.value;
		if (value === undefined && !PICKED.has(field.type)) {
			const foreign = field.type === 'currency' && otherCurrency(offer.text, currencyOf(field));
			value = foreign ? undefined : cellReader(app.ws)(field, offer.text);
		}
		dropOffer(row, field.id);
		if (value === undefined) {
			const r = rowIndex.get(row);
			const c = fieldIndex.get(field.id);
			if (r === undefined || c === undefined) return;
			select(r, c);
			flushSync();
			beginEdit(offer.text);
			return;
		}
		applyWithUndo(
			[...newChoiceChanges(field, value), ...updateRow(app.ws, row, { [field.id]: value })],
			words.cellChanged(field.name)
		);
		table?.focus({ preventScroll: true });
	}

	// One offer on screen: the selected cell's, else the first.
	const offerAt = $derived.by(() => {
		void app.version;
		if (!edits) return undefined;
		const waiting = offersHeld().filter(
			({ scope, field }) => rowIndex.has(scope) && fieldIndex.has(field)
		);
		const selected = waiting.find(
			({ scope, field }) => rowIndex.get(scope) === headRow && fieldIndex.get(field) === headCol
		);
		return selected ?? waiting[0];
	});

	// Back puts the offer away until the selection moves.
	let shelvedAt = $state.raw<Pos | null | undefined>(undefined);

	const covered = $derived(
		editing !== null ||
			shelvedAt === head ||
			rowOpen ||
			fieldOpen ||
			menuOpen ||
			rowMenuOpen ||
			formulaEdit !== null ||
			imageCell !== null
	);

	onMount(() => beforeLeaving(commitForLeaving));

	function commitDraft({
		down = 0,
		across = 0,
		leaving = false
	}: { down?: number; across?: number; leaving?: boolean } = {}): void {
		const target = editing;
		if (target === null) return;
		const field = app.ws.field(target.field);
		if (field === undefined) {
			editing = null;
			return;
		}
		if (draft === target.initial && (target.row !== BLANK || leaving)) {
			settle(target, undefined, down, across, leaving);
			return;
		}
		if (target.restored !== undefined && movedSince(target)) {
			editing = null;
			setAside(target.row, target.field, draft);
			return;
		}
		if (field.type === 'currency' && otherCurrency(draft, currencyOf(field))) {
			showToast(words.otherCurrency(currencyName(currencyOf(field))));
			if (leaving) editing = null;
			return;
		}
		const value = cellReader(app.ws)(field, draft);
		if (value === undefined) {
			showToast(invalidText(field, draft));
			if (leaving) editing = null;
			return;
		}
		settle(target, value, down, across, leaving);
	}

	function keepDuration(target: Editing): void {
		const before =
			target.row === BLANK ? null : (app.ws.live(target.row)?.data[target.field] ?? null);
		settle(target, before === drawerValue ? undefined : drawerValue, 0, 0, false);
	}

	function cancelEdit(): void {
		editing = null;
		table?.focus({ preventScroll: true });
	}

	function initialDraft(field: FieldDef, row: Rec | undefined): string {
		const value = row === undefined ? freshValue(field) : row.data[field.id];
		return typeof value === 'number' && affixed(field)
			? bareText(field, value)
			: editText(field, value);
	}

	function affixed(field: FieldDef): boolean {
		return field.type === 'currency' || field.type === 'percent' || field.type === 'number';
	}

	function toggleCheck(rowKey: string, field: FieldDef): void {
		const row = rowKey === BLANK ? undefined : app.ws.live(rowKey);
		const created = writeCell(rowKey, field, row?.data[field.id] !== true);
		if (created !== null) {
			flushSync();
			selectPos(created, field.id);
		}
	}

	function beginEdit(typed?: string, touch = false): void {
		if (head === null) return;
		const field = fields[headCol];
		if (field === undefined) return;
		const row = rows[headRow] as Rec | undefined;
		const key = row?.id ?? BLANK;
		if (field.type === 'image') {
			const edit = writable(row, field);
			if (row !== undefined && (edit || imagesOf(row.data[field.id]).length > 0)) {
				imageCell = { row: row.id, field, edit };
			}
			return;
		}
		const [factor] = pairOf(columns[headCol].fold);
		if (factor !== undefined && writable(row, factor)) {
			spread(columns[headCol].fold as Fold);
			flushSync();
			selectPos(key, factor.id);
			beginEdit(typed, touch);
			return;
		}
		if (field.type === 'formula') {
			if (!owned) return;
			const cell = document.getElementById(cellId(headRow, headCol));
			if (cell !== null) formulaEdit = { field: field.id, anchor: cell, typed: typed ?? '' };
			return;
		}
		if (!writable(row, field)) return;
		parkDraft();
		if (field.type === 'check') {
			toggleCheck(key, field);
			return;
		}
		const initial = initialDraft(field, row);
		const drawn =
			touch && typed === undefined && !wide.current
				? isDated(field.type)
					? 'date'
					: field.type === 'duration'
						? 'duration'
						: null
				: null;
		flushSync(() => {
			// Typed over a range, the range stays for Ctrl+Enter to fill.
			if (typed === undefined || !isRange) anchor = head;
			drawer = drawn;
			drawerValue = row === undefined ? freshValue(field) : (row.data[field.id] ?? null);
			seed = typed ?? '';
			query = seed;
			draft = typed ?? initial;
			editing = {
				row: key,
				field: field.id,
				initial,
				typed: typed !== undefined,
				touch,
				over: row?.data[field.id] ?? null
			};
		});
	}

	const menuMaps = $derived.by(() => {
		void app.version;
		const [row, ...more] = rowMenuOpen ? rangeRows() : [];
		return row === undefined || more.length > 0 ? null : mapsUrl(app.ws, row.id);
	});

	const menuKeep = $derived.by(() => {
		void app.version;
		if (!rowMenuOpen || !wide.current || head === null) return null;
		const field = fields[headCol];
		const row = rows[headRow] as Rec | undefined;
		if (field === undefined || row === undefined) return null;
		const kind = kindOf(field);
		const cell = cellValue(row, field, computed);
		if (kind === 'image' || (kind !== 'check' && blank(cell))) return null;
		const condition: Condition =
			kind === 'check'
				? { field: field.id, op: cell === true ? 'checked' : 'unchecked' }
				: kind === 'choice' || kind === 'choices' || kind === 'link'
					? { field: field.id, op: 'any-of', value: [cell].flat().map(String) }
					: { field: field.id, op: 'is', value: cell as number | string };
		return {
			value: kind === 'check' ? field.name : cellText(app.ws, field, cell),
			run: () => {
				const others = filters.filter(
					(item) => item.field !== condition.field || item.op !== condition.op
				);
				backToTop();
				setConfig({ filters: [...others, condition] }, words.filterChanged);
			}
		};
	});

	function rangeRows(): Rec[] {
		return rows.slice(Math.max(0, top), Math.min(rows.length, bottom + 1));
	}

	function rangeFields(): FieldDef[] {
		return fields.slice(Math.max(0, left), right + 1);
	}

	/** `moving`: a cut, whose images can't travel as text and so stay where they are. */
	function clearRange(moving = false): number | null {
		const clearable = rangeFields().filter(
			(field) => !locked.has(field.id) && !(moving && field.type === 'image')
		);
		const changes = clearChanges(app.ws, clearable, rangeRows());
		const count = changes.length;
		return applyWithUndo(changes, words.cleared(count))?.id ?? null;
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.target !== table || head === null) return;
		const command = event.metaKey || event.ctrlKey;
		const extend = event.shiftKey;
		const lastRow = Math.max(0, rows.length - 1);
		const lastCol = fields.length - 1;
		const page = Math.max(1, Math.floor((viewHeight - headRoom) / rowHeight));

		const moves: Record<string, () => [number, number]> = {
			ArrowUp: () => [command ? 0 : headRow - 1, headCol],
			ArrowDown: () => [command ? lastRow : headRow + 1, headCol],
			ArrowLeft: () => [headRow, command ? 0 : headCol - 1],
			ArrowRight: () => [headRow, command ? lastCol : headCol + 1],
			Home: () => [command ? 0 : headRow, 0],
			End: () => [command ? lastRow : headRow, lastCol],
			PageUp: () => [headRow - page, headCol],
			PageDown: () => [headRow + page, headCol]
		};

		if (
			event.altKey &&
			event.shiftKey &&
			(event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
			fields[headCol] !== undefined
		) {
			event.preventDefault();
			const field = fields[headCol];
			const by = event.key === 'ArrowRight' ? RESIZE_STEP : -RESIZE_STEP;
			const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, widths[headCol] + by));
			setConfig(
				{ widths: { ...view.config.widths, [field.id]: next } },
				words.columnResized(field.name),
				applyCell
			);
			return;
		}

		if (event.altKey && event.key === 'ArrowDown' && fields[headCol] !== undefined && !readOnly) {
			event.preventDefault();
			menuAnchor = table?.querySelector<HTMLElement>(`th[aria-colindex="${headCol + 2}"]`) ?? null;
			menuField = fields[headCol].id;
			menuOpen = true;
			return;
		}

		const move = moves[event.key];
		if (move !== undefined) {
			event.preventDefault();
			const [r, c] = move();
			select(r, c, extend);
			return;
		}

		if (event.key === 'Tab') {
			const step = event.shiftKey ? -1 : 1;
			let r = headRow;
			let c = headCol + step;
			if (c > lastCol) {
				c = 0;
				r += 1;
			} else if (c < 0) {
				c = lastCol;
				r -= 1;
			}
			// Off either end of the grid, Tab leaves it as anywhere else on the page.
			if (r < 0 || r >= total) return;
			event.preventDefault();
			select(r, c);
		} else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
			event.preventDefault();
			openRowMenuAtHead();
		} else if (event.key === 'Enter' || event.key === 'F2') {
			event.preventDefault();
			beginEdit();
		} else if (event.key === 'Escape') {
			if (isRange) {
				event.preventDefault();
				anchor = head;
			} else if (entered.length > 0) {
				event.preventDefault();
				head = anchor = null;
			}
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			clearRange();
		} else if (
			command &&
			!event.altKey &&
			!event.shiftKey &&
			['d', 'r'].includes(event.key.toLowerCase())
		) {
			event.preventDefault();
			fillFromEdge(event.key.toLowerCase() === 'd');
		} else if (command && !event.altKey && ['c', 'x'].includes(event.key.toLowerCase())) {
			if (!event.shiftKey) armCatcher(rangeTsv());
		} else if (command && !event.altKey && event.key.toLowerCase() === 'v') {
			armCatcher('');
		} else if (command && event.key.toLowerCase() === 'a') {
			event.preventDefault();
			anchor = posAt(0, 0);
			head = posAt(lastRow, lastCol);
		} else if (event.key === ' ' && command && !event.shiftKey) {
			event.preventDefault();
			if (rows.length === 0) return;
			anchor = posAt(lastRow, headCol === left ? right : left);
			head = posAt(0, headCol);
		} else if (event.key === ' ' && event.shiftKey && !command) {
			event.preventDefault();
			if (headRow >= rows.length) return;
			anchor = posAt(headRow === top ? Math.min(bottom, lastRow) : top, lastCol);
			head = posAt(headRow, 0);
		} else if (stampOf(event) !== null) {
			const text = stampText(fields[headCol], stampOf(event) === 'time');
			if (text === null) return;
			event.preventDefault();
			beginEdit(text);
		} else if (event.key === ' ' && fields[headCol]?.type === 'image') {
			event.preventDefault();
			const row = rows[headRow] as Rec | undefined;
			if (row !== undefined && imagesOf(row.data[fields[headCol].id]).length > 0) {
				imageCell = { row: row.id, field: fields[headCol], edit: false };
			}
		} else if (event.key === ' ' && fields[headCol]?.type === 'check') {
			event.preventDefault();
			beginEdit();
		} else if (event.key === 'Dead' || event.key === 'Process') {
			beginEdit('');
		} else if (event.key.length === 1 && !command && !event.altKey) {
			event.preventDefault();
			if (fields[headCol]?.type !== 'check' && fields[headCol]?.type !== 'image') {
				beginEdit(event.key);
			}
		}
	}

	/** Why a paste left values out, when they have one reason to give. */
	function leftOut(paste: Paste): string | null {
		if (paste.foreign !== null) return words.otherCurrency(currencyName(paste.foreign));
		return paste.long > 0 ? fieldWords.tooLong(MAX_CELL) : null;
	}

	/** Ctrl+Enter: what is typed goes into every cell of the range, as one paste. */
	function fillDraft(): void {
		const target = editing;
		const box = { top: Math.max(0, top), bottom: Math.min(rows.length - 1, bottom) };
		if (target === null) return;
		if (!isRange || box.top > box.bottom) {
			commitDraft();
			return;
		}
		const matrix = fillSelection([[draft]], box.bottom - box.top + 1, right - left + 1);
		const paste = pasteChanges(app.ws, tableId, fields, rows, { row: box.top, col: left }, matrix, {
			locked,
			adds,
			newChoices: owned
		});
		editing = null;
		const filled = words.filled(paste.rows * paste.cols - paste.skipped - paste.kept);
		const group = app.apply(paste.changes, filled);
		const note = leftOut(paste);
		if (group !== null || note !== null) showToast(note ?? filled, group?.id ?? null);
		table?.focus({ preventScroll: true });
	}

	function ondraftkeydown(event: KeyboardEvent): void {
		if (suggestions?.onkeydown(event)) return;
		const step = event.shiftKey ? -1 : 1;
		const lines = editing !== null && app.ws.field(editing.field)?.type === 'longtext';
		if (event.key === 'Enter' && lines && (event.shiftKey || event.altKey)) {
			if (event.altKey && event.currentTarget instanceof HTMLTextAreaElement) {
				event.preventDefault();
				event.currentTarget.setRangeText(
					'\n',
					event.currentTarget.selectionStart,
					event.currentTarget.selectionEnd,
					'end'
				);
				draft = event.currentTarget.value;
			}
		} else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			fillDraft();
		} else if (
			(event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
			editing !== null &&
			app.ws.field(editing.field)?.type === 'duration'
		) {
			event.preventDefault();
			const field = app.ws.field(editing.field);
			if (field === undefined) return;
			const current = cellReader(app.ws)(field, draft);
			draft = editText(field, durationStep(current, event.key === 'ArrowUp' ? 1 : -1));
		} else if (stampOf(event) !== null && editing !== null) {
			const field = app.ws.field(editing.field);
			const text = field === undefined ? null : stampText(field, stampOf(event) === 'time');
			const input = event.currentTarget;
			if (
				text === null ||
				!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)
			)
				return;
			event.preventDefault();
			if (field !== undefined && isDated(field.type)) {
				draft = text;
			} else {
				input.setRangeText(text, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
				draft = input.value;
			}
		} else if (event.key === 'Enter') {
			event.preventDefault();
			commitDraft({ down: step });
		} else if (event.key === 'Tab') {
			event.preventDefault();
			commitDraft({ across: step });
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			cancelEdit();
		} else if (editing?.typed && event.key.startsWith('Arrow')) {
			event.preventDefault();
			if (event.key === 'ArrowDown') commitDraft({ down: 1 });
			else if (event.key === 'ArrowUp') commitDraft({ down: -1 });
			else if (event.key === 'ArrowRight') commitDraft({ across: 1 });
			else commitDraft({ across: -1 });
		}
	}

	function cellFrom(target: EventTarget | null): { r: number; c: number } | null {
		const element = target instanceof Element ? target.closest<HTMLElement>('td[data-c]') : null;
		return element === null ? null : { r: Number(element.dataset.r), c: Number(element.dataset.c) };
	}

	function cellAtPoint(x: number, y: number): { r: number; c: number } {
		const box = (scroller as HTMLElement).getBoundingClientRect();
		const r = layout.rowAt(y - box.top + scrollTop - headRoom);
		const inside = x - box.left;
		const across = inside >= stickyEnd ? inside + scrollLeft : inside;
		const c = lefts.findIndex((edge, index) => index > 0 && across < edge);
		return { r, c: (c === -1 ? fields.length : c) - 1 };
	}

	function scrollWhileDragging(point: { x: number; y: number }, step: () => void): () => void {
		let frame = requestAnimationFrame(function tick() {
			if (scroller !== undefined) {
				const box = scroller.getBoundingClientRect();
				const dx =
					point.x > box.right - 24
						? point.x - (box.right - 24)
						: point.x < box.left + stickyEnd
							? point.x - (box.left + stickyEnd)
							: 0;
				const dy =
					point.y > box.bottom - 24
						? point.y - (box.bottom - 24)
						: point.y < box.top + headRoom
							? point.y - (box.top + headRoom)
							: 0;
				if (dx !== 0 || dy !== 0) {
					scroller.scrollBy(dx / 4, dy / 4);
					scrollTop = scroller.scrollTop;
					scrollLeft = scroller.scrollLeft;
					step();
				}
			}
			frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	}

	let pointerKind = 'mouse';
	let clickedActive = false;
	let dragged = false;

	function onbodypointerdown(event: PointerEvent): void {
		pointerKind = event.pointerType;
		const cell = cellFrom(event.target);
		if (
			cell === null ||
			event.pointerType === 'touch' ||
			event.button !== 0 ||
			(event.target as Element).closest('input, textarea') !== null
		) {
			return;
		}
		commitDraft({ leaving: true });
		clickedActive =
			focused && !event.shiftKey && !isRange && headRow === cell.r && headCol === cell.c;
		dragged = false;
		select(cell.r, cell.c, event.shiftKey);

		const point = { x: event.clientX, y: event.clientY };
		const extend = (): void => {
			const over = cellAtPoint(point.x, point.y);
			if (over.r !== headRow || over.c !== headCol) {
				dragged = true;
				select(over.r, over.c, true);
			}
		};
		const stopScroll = scrollWhileDragging(point, extend);
		const onmove = (move: PointerEvent): void => {
			point.x = move.clientX;
			point.y = move.clientY;
			extend();
		};
		const onup = (): void => {
			stopScroll();
			window.removeEventListener('pointermove', onmove);
			window.removeEventListener('pointerup', onup);
		};
		window.addEventListener('pointermove', onmove);
		window.addEventListener('pointerup', onup);
	}

	function onbodymousedown(event: MouseEvent): void {
		const cell = cellFrom(event.target);
		if (cell !== null && (event.target as Element).closest('input, textarea') === null) {
			event.preventDefault();
			// Focus with nothing selected selects the first cell and scrolls up to it; a right press reaches here first.
			if (head === null) select(cell.r, cell.c);
			if (pointerKind !== 'touch') table?.focus({ preventScroll: true });
		}
	}

	function onbodyclick(event: MouseEvent): void {
		const cell = cellFrom(event.target);
		const target = event.target as Element;
		if (cell === null || target.closest('input, textarea') !== null) return;
		const field = fields[cell.c];
		if (field === undefined) return;
		// A mouse follows a link in a cell; a tap edits it, as it edits any cell.
		if (target.closest('a[href]') !== null) {
			if (pointerKind !== 'touch') return;
			event.preventDefault();
		}

		const stars = target.closest<HTMLElement>('[data-stars]');
		if (field.type === 'rating' && stars !== null && !dragged && !event.shiftKey) {
			const row = rows[cell.r] as Rec | undefined;
			if (!writable(row, field)) return;
			const picked = starAt(field, stars, event.clientX);
			const created = writeCell(
				row?.id ?? BLANK,
				field,
				picked === row?.data[field.id] ? null : picked
			);
			if (created !== null) {
				flushSync();
				selectPos(created, field.id);
			}
			return;
		}

		if (pointerKind === 'touch') {
			commitDraft({ leaving: true });
			select(cell.r, cell.c);
			beginEdit(undefined, true);
			return;
		}
		if (dragged || event.shiftKey) return;
		if (
			field.type === 'check' ||
			field.type === 'choice' ||
			field.type === 'choices' ||
			field.type === 'link' ||
			clickedActive
		) {
			beginEdit();
		}
	}

	function starAt(field: FieldDef, stars: HTMLElement, x: number): number {
		const { min, max, step } = ratingScale(field);
		const box = stars.getBoundingClientRect();
		const at = ((x - box.left) / box.width) * max;
		const picked = step === 0.5 ? Math.ceil(at * 2) / 2 : Math.ceil(at);
		return Math.min(max, Math.max(min === 0 ? step : min, picked));
	}

	function rangeCells(): string[][] {
		return rangeRows().map((row) =>
			rangeFields().map((field) => copyText(app.ws, field, cellValue(row, field, computed)))
		);
	}

	function rangeTsv(): string {
		return toTsv(rangeCells());
	}

	function backToGrid(): void {
		clearTimeout(catcherRelease);
		if (catcher !== undefined) catcher.value = '';
		table?.focus({ preventScroll: true });
	}

	// WebKit fires no clipboard event on a page with nothing selected, so the shortcut's default action gets a selected field to act on.
	function armCatcher(text: string): void {
		if (catcher === undefined) return;
		catcher.value = text;
		catcher.focus({ preventScroll: true });
		catcher.select();
		clearTimeout(catcherRelease);
		catcherRelease = setTimeout(backToGrid, 100);
	}

	function oncatchercopy(event: ClipboardEvent, cut = false): void {
		if (event.clipboardData === null) return;
		event.clipboardData.setData('text/plain', catcher?.value ?? '');
		event.clipboardData.setData('text/html', toHtml(rangeCells()));
		event.preventDefault();
		const height = bottom - top + 1;
		const count = height * rangeFields().length;
		// Synced cells and images are copied, never cleared: a cut of only those is a copy.
		const cleared = cut
			? height *
				rangeFields().filter((field) => !locked.has(field.id) && field.type !== 'image').length
			: 0;
		backToGrid();
		const undo = cleared > 0 ? clearRange(true) : null;
		showToast(cleared > 0 ? words.cut(cleared) : words.copied(count), undo);
	}

	async function pasteImages(row: Rec, field: FieldDef, files: File[]): Promise<void> {
		const added = await addImages(field.base, files, imagesOf(row.data[field.id]).length);
		if (added.length === 0) return;
		const kept = imagesOf(app.ws.live(row.id)?.data[field.id]);
		applyWithUndo(
			updateRow(app.ws, row.id, { [field.id]: imagesValue([...kept, ...added]) }),
			imageWords.added(added.length)
		);
	}

	type LinkedCell = { row: string; field: FieldDef; links: string[] };

	/** Image cells of the paste that received links: the server fetches those, after the rest lands. */
	function linkedCells(at: { row: number; col: number }, matrix: string[][]): LinkedCell[] {
		if (!fetchesLinks()) return [];
		const cells: LinkedCell[] = [];
		matrix.forEach((line, offset) => {
			const row = rows[at.row + offset] as Rec | undefined;
			line.forEach((raw, index) => {
				const field = fields[at.col + index] as FieldDef | undefined;
				if (row === undefined || field?.type !== 'image' || !writable(row, field)) return;
				const links = imageLinks(raw);
				if (links.length > 0) cells.push({ row: row.id, field, links });
			});
		});
		return cells;
	}

	async function pasteLinks(cells: LinkedCell[]): Promise<void> {
		const held = ({ row, field }: LinkedCell): number =>
			imagesOf(app.ws.live(row)?.data[field.id]).length;
		const fetched = await fetchLinks(
			cells[0].field.base,
			cells.flatMap((cell) => cell.links.slice(0, Math.max(0, MAX_IMAGES - held(cell))))
		);
		let count = 0;
		const changes = cells.flatMap((cell) => {
			const kept = app.ws.live(cell.row);
			if (kept === undefined) return [];
			const added = linkedImages(cell.links, held(cell), fetched);
			if (added.length === 0) return [];
			count += added.length;
			return updateRow(app.ws, cell.row, {
				[cell.field.id]: imagesValue([...imagesOf(kept.data[cell.field.id]), ...added])
			});
		});
		if (changes.length > 0) applyWithUndo(changes, imageWords.added(count));
	}

	function oncatcherpaste(event: ClipboardEvent): void {
		backToGrid();
		if (head === null || fields.length === 0) return;
		const files = [...(event.clipboardData?.files ?? [])];
		const target = rows[headRow] as Rec | undefined;
		if (
			files.length > 0 &&
			fields[headCol]?.type === 'image' &&
			target !== undefined &&
			writable(target, fields[headCol])
		) {
			event.preventDefault();
			void pasteImages(target, fields[headCol], files);
			return;
		}
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (text === '') return;
		event.preventDefault();
		const at = { row: top, col: left };
		const matrix = fillSelection(parseTsv(text), bottom - top + 1, right - left + 1);
		const linked = linkedCells(at, matrix);
		if (linked.length > 0) void pasteLinks(linked);
		const access = { locked, adds, newChoices: owned };
		const paste = pasteChanges(app.ws, tableId, fields, rows, at, matrix, access);
		const skipped = paste.skipped - linked.length;
		if (paste.changes.length > 0 || skipped > 0 || linked.length === 0) {
			const count = paste.rows * paste.cols - paste.kept - linked.length;
			const group = app.apply(paste.changes, words.pasteLabel(count));
			showToast(leftOut(paste) ?? words.pasted(count, skipped, paste.kept), group?.id ?? null);
		}
		// Pasted values can bring a column back between those written to.
		const from = fields[at.col]?.id;
		const to = fields[at.col + paste.cols - 1]?.id;
		flushSync();
		if (paste.rows > 0 && paste.cols > 0) {
			select(at.row, fieldIndex.get(from) ?? at.col);
			select(at.row + paste.rows - 1, fieldIndex.get(to) ?? at.col + paste.cols - 1, true);
		}
	}

	function onresizedown(event: PointerEvent, field: FieldDef, index: number): void {
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget as HTMLElement;
		handle.setPointerCapture(event.pointerId);
		const from = event.clientX;
		const width = widths[index];
		const onmove = (move: PointerEvent): void => {
			resizing = {
				field: field.id,
				width: Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width + move.clientX - from)))
			};
		};
		const onup = (): void => {
			handle.removeEventListener('pointermove', onmove);
			handle.removeEventListener('pointerup', onup);
			if (resizing !== null) {
				const { width: next } = resizing;
				setConfig(
					{ widths: { ...view.config.widths, [field.id]: next } },
					words.columnResized(field.name),
					applyCell
				);
			}
			resizing = null;
		};
		handle.addEventListener('pointermove', onmove);
		handle.addEventListener('pointerup', onup);
	}

	function refit(field: FieldDef): void {
		const measure = fitMeasure();
		if (measure !== null) {
			const column = columns.find((item) => item.field === field);
			const sample = sampleRows(allRows);
			fitted = { ...fitted, [field.id]: fitOf(field, sample, measure) };
			if (column?.fold)
				fitted[foldedFit(column as Column)] = fitFolded(column as Column, sample, measure);
		}
		if (view.config.widths?.[field.id] !== undefined) {
			const rest = { ...view.config.widths };
			delete rest[field.id];
			setConfig({ widths: rest }, fieldWords.refitted(field.name), applyCell);
		}
	}

	function applyFill(from: Box, to: Box, series: boolean): void {
		const fill = fillChanges(
			app.ws,
			tableId,
			fields,
			rows,
			computed,
			from,
			to,
			series,
			locked,
			owned
		);
		if (fill.cells === 0) return;
		applyWithUndo(fill.changes, words.filled(fill.cells));
	}

	/** Ctrl+D and Ctrl+R: the first row or column copied over the rest, or the one before a single line. */
	function fillFromEdge(down: boolean): void {
		const box = { top: Math.max(0, top), bottom: Math.min(rows.length - 1, bottom), left, right };
		if (box.top > box.bottom) return;
		const [start, end] = down ? (['top', 'bottom'] as const) : (['left', 'right'] as const);
		if (box[start] === box[end]) {
			if (box[start] === 0) return;
			applyFill({ ...box, [start]: box[start] - 1, [end]: box[start] - 1 }, box, false);
		} else {
			applyFill({ ...box, [end]: box[start] }, { ...box, [start]: box[start] + 1 }, false);
		}
	}

	function onfilldown(event: PointerEvent): void {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		dragged = true;
		const from = { top, bottom, left, right };
		const last = { top: 0, bottom: rows.length - 1, left: 0, right: fields.length - 1 };
		const pointer = { x: event.clientX, y: event.clientY };
		const update = (): void => {
			filling = fillTarget(from, cellAtPoint(pointer.x, pointer.y), last);
		};
		const stopScroll = scrollWhileDragging(pointer, update);
		const onmove = (move: PointerEvent): void => {
			pointer.x = move.clientX;
			pointer.y = move.clientY;
			update();
		};
		const onup = (): void => {
			stopScroll();
			window.removeEventListener('pointermove', onmove);
			window.removeEventListener('pointerup', onup);
			const to = filling;
			filling = null;
			if (to === null) return;
			applyFill(from, to, true);
			flushSync();
			select(Math.min(from.top, to.top), Math.min(from.left, to.left));
			select(Math.max(from.bottom, to.bottom), Math.max(from.right, to.right), true);
		};
		window.addEventListener('pointermove', onmove);
		window.addEventListener('pointerup', onup);
	}

	// Set by a menu item that opens something of its own, run once the menu has let focus go.
	let afterMenu: (() => void) | null = null;

	function onmenuclosed(event: Event): void {
		event.preventDefault();
		const next = afterMenu;
		afterMenu = null;
		if (next === null) table?.focus({ preventScroll: true });
		else next();
	}

	function columnAction(action: ColumnAction): void {
		const field = menuFieldDef;
		const anchor = menuAnchor;
		if (field === undefined || anchor === null) return;
		const index = app.ws.fields(tableId).findIndex((other) => other.id === field.id);
		if (action === 'rename') {
			afterMenu = () => {
				renameDraft = field.name;
				renaming = field.id;
			};
		} else if (action === 'formula') {
			afterMenu = () => (formulaEdit = { field: field.id, anchor, typed: '' });
		} else if (action === 'insert-left' || action === 'insert-right') {
			const at = index + (action === 'insert-right' ? 1 : 0);
			afterMenu = () => {
				if (wide.current) addColumn(at);
				else {
					insertAt = at;
					shell.addingField = true;
				}
			};
		} else if (action === 'fill') {
			void fillColumn(field.id);
		} else if (action === 'settings') {
			afterMenu = () => {
				fieldId = field.id;
				preset = null;
				fieldOpen = true;
			};
		} else if (action === 'hide') {
			setConfig(
				{ hidden: [...(view.config.hidden ?? []), field.id] },
				fieldWords.hidden(field.name)
			);
		} else if (action === 'filter') {
			afterMenu = () => {
				shell.filterColumn = field.id;
				shell.rules = 'filter';
			};
		} else if (action === 'colors') {
			afterMenu = () => (shell.rules = 'colors');
		} else if (action === 'find') {
			if (!wide.current) rowOpen = false;
			afterMenu = () => openFind(true);
		} else if (action === 'duplicate') {
			const name = numberedName(
				app.ws.fields(tableId).map((other) => other.name),
				names.copy(field.name)
			);
			applyWithUndo(duplicateField(app.ws, field.id, name).changes, fieldWords.duplicated(name));
		} else {
			const label = fieldWords.deleted(field.name);
			applyWithUndo(deleteRecords(app.ws, [field.id]), label);
		}
	}

	const newColumn = (name: string, at: number | undefined) =>
		addField(app.ws, tableId, { name, type: 'text', auto: true }, at);

	function addColumn(at?: number): void {
		const taken = app.ws.fields(tableId).map((field) => field.name);
		const name = numberedName(taken, names.field);
		const made = newColumn(name, at);
		const group = app.apply(made.changes, fieldWords.added(name));
		if (group === null) return;
		naming = { field: made.id, group: group.id, at };
		renameDraft = '';
		renaming = made.id;
	}

	/** Takes the unnamed column back, and makes it again under its name in one step to undo. */
	function nameColumn(name: string): void {
		if (naming === null) return;
		const { group, at } = naming;
		naming = null;
		renaming = null;
		app.undo(group);
		const holder = nameTaken(app.ws.fields(tableId), name);
		if (holder !== undefined) showToast(fieldWords.nameTaken(holder.name));
		if (name === '' || holder !== undefined) {
			table?.focus({ preventScroll: true });
			return;
		}
		const made = newColumn(name, at);
		applyWithUndo(made.changes, fieldWords.added(name));
		flushSync();
		selectPos(rows[0]?.id ?? BLANK, made.id);
		table?.focus({ preventScroll: true });
		// Past the screen edge, the "+" stays in reach for the next one.
		if (at === undefined && scroller) scroller.scrollLeft = scroller.scrollWidth;
	}

	function cancelRename(): void {
		if (naming !== null) {
			nameColumn('');
			return;
		}
		renaming = null;
		table?.focus({ preventScroll: true });
	}

	let openedAt = -Infinity;

	// The first click opens a modal menu, so no `dblclick` reaches the header.
	function renameOnSecondClick(event: PointerEvent): void {
		const field = menuFieldDef;
		if (!menuOpen || !owned || field === undefined || event.timeStamp - openedAt > 500) return;
		const box = menuAnchor?.getBoundingClientRect();
		if (!box || event.clientX < box.left || event.clientX > box.right) return;
		if (event.clientY < box.top || event.clientY > box.bottom) return;
		// Its press would take the focus back from the name box.
		event.preventDefault();
		afterMenu = () => {
			renameDraft = field.name;
			renaming = field.id;
		};
		menuOpen = false;
	}

	$effect(() => {
		if (!shell.addingField || !wide.current) return;
		untrack(() => {
			shell.addingField = false;
			addColumn();
		});
	});

	function renameField(field: FieldDef): void {
		const name = renameDraft.trim();
		if (naming?.field === field.id) return nameColumn(name);
		renaming = null;
		const holder = nameTaken(app.ws.fields(field.table), name, field.id);
		if (holder !== undefined) {
			showToast(fieldWords.nameTaken(holder.name));
		} else if (name !== '' && name !== field.name) {
			applyWithUndo(updateRecord(app.ws, field.id, { name }), fieldWords.renamed(name));
		}
		table?.focus({ preventScroll: true });
	}

	function openRowMenuAtHead(): void {
		if (head === null || headRow >= rows.length || readOnly) return;
		const box = document.getElementById(cellId(headRow, headCol))?.getBoundingClientRect();
		if (box === undefined) return;
		point = { x: box.left, y: box.bottom };
		rowMenuOpen = true;
	}

	function onbodycontextmenu(event: MouseEvent): void {
		if (readOnly) return;
		const target = event.target as Element;
		if (target === table) {
			event.preventDefault();
			openRowMenuAtHead();
			return;
		}
		if (target.closest('input, textarea, thead') !== null) return;
		const header = target.closest<HTMLElement>('td[role="rowheader"]');
		const cell =
			cellFrom(target) ?? (header === null ? null : { r: Number(header.dataset.r), c: 0 });
		if (cell === null || cell.r >= rows.length) return;
		event.preventDefault();
		commitDraft({ leaving: true });
		const inside =
			head !== null && cell.r >= top && cell.r <= bottom && cell.c >= left && cell.c <= right;
		if (!inside) select(cell.r, cell.c);
		point = { x: event.clientX, y: event.clientY };
		rowMenuOpen = true;
	}

	function insertRow(below: boolean): void {
		const near = rows[below ? Math.min(bottom, rows.length - 1) : Math.max(0, top)];
		if (near === undefined) return;
		const ordered = app.ws.rows(tableId);
		const index = ordered.findIndex((row) => row.id === near.id);
		const created = (row: Rec | undefined): number | undefined => {
			const at = row?.data[CREATED];
			return typeof at === 'number' ? at : undefined;
		};
		const here = created(near) ?? wallTime();
		const next = created(ordered[index + (below ? 1 : -1)]);
		const at = next === undefined ? here + (below ? 1 : -1) : (here + next) / 2;
		const values: Record<string, Value> = todayDates();
		// A row inserted inside a group stays in it.
		if (groupField !== undefined && groupField.type !== 'formula' && !locked.has(groupField.id))
			values[groupField.id] = near.data[groupField.id] ?? null;
		// Under a date's line, it takes what the line says.
		Object.assign(values, lineOf(near));
		const field = fields[Math.max(0, headCol)]?.id ?? '';
		const made = insertRows(app.ws, tableId, [values], at);
		const group = app.apply(made.changes, words.rowAdded);
		addedRow('grid', made.ids[0], group?.id);
		entered = [...entered, made.ids[0]];
		// Before anything reads the columns, or the empty row brings back those said once.
		head = anchor = { row: made.ids[0], field, r: 0 };
		lightUp(made.ids);
		flushSync();
		selectPos(made.ids[0], field);
	}

	function duplicateRange(): void {
		const ids = rangeRows().map((row) => row.id);
		const made = duplicateRows(app.ws, tableId, ids);
		if (made.ids.length === 0) return;
		applyWithUndo(made.changes, words.rowsDuplicated(made.ids.length));
		flushSync();
		selectPos(made.ids[0], fields[Math.max(0, headCol)]?.id ?? '');
	}

	function deleteRows(): void {
		const ids = rangeRows().map((row) => row.id);
		if (ids.length === 0) return;
		const label = words.rowDeleted(ids.length);
		applyWithUndo(deleteRecords(app.ws, ids), label);
		flushSync();
		select(Math.min(Math.max(0, top), rows.length), Math.max(0, headCol));
	}

	async function copyRange(): Promise<void> {
		const count = rangeRows().length * rangeFields().length;
		try {
			await navigator.clipboard.writeText(rangeTsv());
			showToast(words.copied(count));
		} catch {
			showToast(words.copyFailed);
		}
	}

	function dropIndex(clientX: number): number {
		const box = (scroller as HTMLElement).getBoundingClientRect();
		const inside = clientX - box.left;
		const across = inside >= stickyEnd ? inside + scrollLeft : inside;
		for (let index = 0; index < fields.length; index += 1) {
			if (across < lefts[index] + widths[index] / 2) return index;
		}
		return fields.length;
	}

	function onheaderdown(event: PointerEvent, field: FieldDef): void {
		if (event.button !== 0 || event.pointerType === 'touch' || !owned) return;
		const from = event.clientX;
		const point = { x: event.clientX, y: event.clientY + headHeight * 2 };
		let stopScroll: (() => void) | null = null;

		const update = (): void => {
			columnDrag = { field: field.id, at: dropIndex(point.x) };
		};
		const onmove = (move: PointerEvent): void => {
			point.x = move.clientX;
			if (columnDrag === null && Math.abs(point.x - from) < DRAG_START) return;
			stopScroll ??= scrollWhileDragging(point, update);
			update();
		};
		const onup = (): void => {
			stopScroll?.();
			window.removeEventListener('pointermove', onmove);
			window.removeEventListener('pointerup', onup);
			const drag = columnDrag;
			columnDrag = null;
			if (drag !== null) {
				ignoreHeaderClick = true;
				setTimeout(() => (ignoreHeaderClick = false));
				moveField(field, drag.at);
			}
		};
		window.addEventListener('pointermove', onmove);
		window.addEventListener('pointerup', onup);
	}

	function moveField(field: FieldDef, at: number): void {
		// A fold stands where its first column is, and goes whole.
		const whole = (column: Column | undefined): string[] =>
			column === undefined ? [] : (column.fold?.members ?? [column.field.id]);
		const before = fields[at];
		if (before?.id === field.id) return;
		const moved = whole(columns.find((column) => column.field.id === field.id));
		const next = whole(columns[at]);
		const all = app.ws.fields(tableId).map((other) => other.id);
		const ids = all.filter((id) => !moved.includes(id));
		const place = before === undefined ? ids.length : ids.findIndex((id) => next.includes(id));
		if (place === -1) return;
		ids.splice(place, 0, ...all.filter((id) => moved.includes(id)));
		const changes = reorder(app.ws, ids);
		applyWithUndo(changes, fieldWords.shifted(field.name));
	}

	function openMenu(event: MouseEvent, field: FieldDef): void {
		if (ignoreHeaderClick) return;
		menuAnchor = (event.currentTarget as HTMLElement).closest('th');
		menuField = field.id;
		menuOpen = true;
		openedAt = event.timeStamp;
	}

	const menuFieldDef = $derived(seen.find((field) => field.id === menuField));

	function backToTop(): void {
		if (scroller !== undefined) scroller.scrollTop = 0;
		scrollTop = 0;
	}

	/** On a field the view already sorts by, the key changes in place; on another, it becomes the only key. */
	function sortBy(field: FieldDef, dir: 'asc' | 'desc' | null): void {
		const keys = sortsOf(view.config);
		const has = keys.some((key) => key.field === field.id);
		const next =
			dir === null
				? keys.filter((key) => key.field !== field.id)
				: has
					? keys.map((key) => (key.field === field.id ? { ...key, dir } : key))
					: [{ field: field.id, dir }];
		backToTop();
		const config = { sort: next.length === 0 ? null : next };
		if (next.length === 0) setConfig(config, words.sortCleared);
		else setConfig(config, words.sortChanged, quietly);
	}

	function addSort(field: FieldDef): void {
		backToTop();
		setConfig(
			{ sort: [...sortsOf(view.config), { field: field.id, dir: 'asc' }] },
			words.sortChanged,
			quietly
		);
	}

	const sortKeys = $derived(sortsOf(view.config));

	function sortOf(field: FieldDef): { dir: 'asc' | 'desc'; level: number } | null {
		const level = sortKeys.findIndex((key) => key.field === field.id);
		return level === -1 ? null : { dir: sortKeys[level].dir, level };
	}

	function stopFiltering(): void {
		setConfig({ filters: [] }, words.filterCleared);
	}

	function settleFilter(): void {
		if (liveFilter === null || menuField === null) return;
		const saved = view.config.filters ?? [];
		const next = quickFiltered(menuField, liveFilter.trim());
		liveFilter = null;
		if (JSON.stringify(next) !== JSON.stringify(saved)) {
			backToTop();
			setConfig({ filters: next }, next.length === 0 ? words.filterCleared : words.filterChanged);
		}
	}

	let finding = $state(false);
	let replacing = $state(false);
	let needle = $state('');
	let replacement = $state('');
	let found = $state(-1);
	let findInput = $state<HTMLInputElement>();
	let panel = $state<HTMLElement>();

	// Every row is searched, the ones the window leaves out of the DOM included.
	const matches = $derived.by(() => {
		const text = needle.trim().toLocaleLowerCase();
		if (!finding || text === '') return [];
		const out: { r: number; c: number; field: FieldDef }[] = [];
		// What a fold, a date's line or the line above says is found too, where it stands for the row.
		const places = seen.flatMap((field) => {
			const own = fieldIndex.get(field.id);
			if (own !== undefined) return [{ field, c: own }];
			const fold = wideness.folds.find((item) => item.members.includes(field.id));
			if (fold !== undefined) return [{ field, c: fieldIndex.get(fold.lead) ?? 0 }];
			return wideness.same.includes(field.id) ? [{ field, c: 0 }] : [];
		});
		rows.forEach((row, r) => {
			for (const { field, c } of places) {
				const shown = cellText(app.ws, field, cellValue(row, field, computed));
				if (shown.toLocaleLowerCase().includes(text)) out.push({ r, c, field });
			}
		});
		return out;
	});

	const hit = $derived(found === -1 ? undefined : matches[found]);

	function openFind(replace: boolean): void {
		finding = true;
		replacing ||= replace && edits;
		flushSync();
		findInput?.focus();
		findInput?.select();
	}

	function closeFind(): void {
		finding = false;
		replacing = false;
		found = -1;
		// The phone's search box shows this text and would go on hiding rows.
		if (!wide.current) needle = '';
		table?.focus({ preventScroll: true });
	}

	function stepFind(by: number): void {
		if (matches.length === 0) return;
		if (!wide.current) return;
		found = (found + by + matches.length) % matches.length;
		const { r, c } = matches[found];
		select(r, c);
	}

	function onfindkeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter') {
			event.preventDefault();
			stepFind(event.shiftKey ? -1 : 1);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeFind();
		}
	}

	const TEXT_LIKE = new Set<FieldType>(['text', 'longtext', 'url', 'email', 'phone']);

	/** Every match in a text-like field, as one undo step; a value its field won't take stays as it was. */
	function replaceAll(): void {
		const text = needle.trim();
		if (text === '') return;
		const pattern = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'giu');
		const read = cellReader(app.ws);
		const updates = new Map<string, Record<string, Value>>();
		let refused = 0;
		for (const { r, field } of matches) {
			const row = rows[r];
			const before = row.data[field.id];
			if (!TEXT_LIKE.has(field.type) || locked.has(field.id) || typeof before !== 'string')
				continue;
			const after = before.replace(pattern, replacement);
			if (after === before) continue;
			const value = after.length > MAX_CELL ? undefined : read(field, after);
			if (value === undefined) {
				refused += 1;
				continue;
			}
			updates.set(row.id, { ...updates.get(row.id), [field.id]: value });
		}
		const count = [...updates.values()].reduce((sum, set) => sum + Object.keys(set).length, 0);
		if (count === 0) {
			showToast(words.replacedNone(refused));
			return;
		}
		const { changes } = writeRows(
			app.ws,
			tableId,
			[...updates].map(([id, values]) => ({ id, values })),
			[]
		);
		const group = app.apply(changes, words.replaced(count));
		showToast(words.replacedRefusing(count, refused), group?.id ?? null);
	}

	/** Anywhere on the page but a field being typed in elsewhere, an open dialog or an open menu. */
	function findable(target: Element): boolean {
		if (panel?.contains(target)) return true;
		const typing =
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			(target instanceof HTMLElement && target.isContentEditable);
		if (typing) return false;
		for (let node: Element | null = target; node !== null; node = node.parentElement) {
			const role = node.getAttribute('role');
			if (role === 'dialog' || role === 'menu') return false;
		}
		return true;
	}

	function onwindowkeydown(event: KeyboardEvent): void {
		const command = event.metaKey || event.ctrlKey;
		const key = event.key.toLowerCase();
		// In the app, Ctrl F is the search panel's.
		if (!command || event.altKey || event.shiftKey || (key !== 'h' && (key !== 'f' || inApp)))
			return;
		if (!(event.target instanceof Element) || !findable(event.target)) return;
		event.preventDefault();
		commitDraft({ leaving: true });
		openFind(key === 'h');
	}

	const pickerOptions = (
		field: FieldDef
	): { id: string; label: string; color?: string | null }[] =>
		hasChoices(field.type)
			? field.choices.map((choice) => ({
					id: choice.name,
					label: choice.name,
					color: choice.color
				}))
			: linkOptions(app.ws, field.target);
</script>

{#snippet dataRow(row: Rec, r: number, line: number)}
	{@const paint = paints?.get(row.id)}
	<tr
		class="group"
		aria-rowindex={line + 2}
		data-fresh={fresh.has(row.id) || undefined}
		data-color={paint?.color ?? undefined}
	>
		<td
			role="rowheader"
			data-r={r}
			class="sticky left-0 z-10 h-cell border-r border-b border-r-rule-col border-b-rule bg-raised p-0"
			style={paint?.color ? rowTint(paint.color) : undefined}
		>
			<span
				class="absolute inset-0 flex items-center justify-center text-sm text-ink-3 tabular-nums {readOnly
					? ''
					: picked.includes(row.id)
						? 'invisible'
						: 'group-focus-within:invisible group-hover:invisible pointer-coarse:invisible'}"
			>
				{r + 1}
			</span>
			{#if !readOnly}
				<span
					class="absolute inset-0 grid place-items-center {picked.includes(row.id)
						? ''
						: 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100'}"
				>
					<Checkbox
						aria-label={words.tickRow(String(r + 1))}
						checked={picked.includes(row.id)}
						onchange={() => pick(row.id)}
					/>
				</span>
			{/if}
		</td>
		{#each fields as field, c (field.id)}
			{@render dataCell(row, r, field, c)}
		{/each}
		<td class="border-b border-rule" aria-hidden="true"></td>
	</tr>
{/snippet}

{#snippet groupHeader(at: number, line: number)}
	{@const group = (groups as RowGroup[])[at]}
	{@const open = !folded.has(group.key)}
	{@const sums = subtotals?.[at]}
	{@const firstSum = fields.findIndex((field) => sums?.has(field.id))}
	{@const span = firstSum === -1 ? fields.length : Math.max(1, firstSum)}
	<tr aria-rowindex={line + 2} data-group={group.key}>
		<td
			class="sticky left-0 z-10 h-line border-r border-b border-r-rule-col border-b-rule bg-raised p-0"
			aria-hidden="true"
		></td>
		<td
			colspan={span}
			class="h-line border-b border-b-rule bg-band p-0 {span === 1
				? 'sticky left-14 z-10 border-r border-r-rule-strong'
				: ''}"
		>
			<button
				type="button"
				aria-expanded={open}
				class="sticky left-14 flex h-full max-w-full min-w-0 items-center gap-1.5 pr-3 pl-2 text-sm text-ink-3 transition-colors motion hover:text-ink {span ===
				1
					? 'w-full'
					: ''} {focus}"
				onclick={() => toggleGroup(group.key)}
			>
				<Icon name={open ? 'chevron-down' : 'chevron'} class="size-3.5 shrink-0 text-ink-3" />
				{#if group.value === null}
					<span class="truncate">{viewWords.noValue}</span>
				{:else}
					<span class="flex min-w-0 items-center overflow-hidden">
						<CellValue field={groupLook(groupField as FieldDef)} value={group.value} />
					</span>
				{/if}
				<span class="text-sm text-ink-3 tabular-nums">{formatNumber(group.rows.length)}</span>
				{#if span === 1 && firstSum === 0}
					{@render subtotal(fields[0], sums?.get(fields[0].id) ?? '', 'ml-auto')}
				{/if}
			</button>
		</td>
		{#each fields.slice(span) as field (field.id)}
			{@const numeric =
				(isNumeric(field.type) && field.type !== 'rating') || field.type === 'formula'}
			<td
				class="h-line border-r border-b border-r-rule-col border-b-rule bg-band px-3 text-sm {numeric
					? 'text-right'
					: field.type === 'check'
						? 'text-center'
						: ''}"
			>
				{#if sums?.get(field.id)}
					{@render subtotal(field, sums.get(field.id) ?? '', '')}
				{/if}
			</td>
		{/each}
		<td class="border-b border-rule bg-band" aria-hidden="true"></td>
	</tr>
{/snippet}

{#snippet onceItem(field: FieldDef, empty: boolean)}
	<span class={empty ? 'truncate' : 'shrink-0 text-ink-3'}>{field.name}</span>
	{#if !empty}
		<span class="flex min-w-0 text-ink">
			<CellValue {field} value={older[0] && readCell(older[0], field)} stars />
		</span>
	{/if}
{/snippet}

{#snippet onceLine()}
	{#snippet said(field: FieldDef, empty: boolean)}
		{#if wide.current}
			<Button
				variant="ghost"
				class="-mx-1.5 h-6.5! max-w-80 min-w-0 shrink-0 gap-1.5! px-1.5! text-sm font-normal!"
				title={words.asColumn}
				onclick={() => showColumn(field.id)}
			>
				{@render onceItem(field, empty)}
			</Button>
		{:else}
			<span class="flex max-w-80 min-w-0 gap-1.5">{@render onceItem(field, empty)}</span>
		{/if}
	{/snippet}
	{#if onceSaid.same.length > 0}
		<b class="shrink-0 font-semibold">{onceSaid.others ? words.otherRows : words.everyRow}</b>
		{#each onceSaid.same as field (field.id)}{@render said(field, false)}{/each}
	{/if}
	{#if onceSaid.empty.length > 0}
		<b class="shrink-0 font-semibold {onceSaid.same.length > 0 ? 'ml-2' : ''}">
			{words.emptyColumns}
		</b>
		{#each onceSaid.empty as field (field.id)}{@render said(field, true)}{/each}
	{/if}
{/snippet}

{#snippet onceAbove()}
	{#if saidLine}
		<div
			class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule-strong bg-band px-4 py-2.5 text-sm"
		>
			{@render onceLine()}
		</div>
	{/if}
{/snippet}

{#snippet daySaid(row: Rec)}
	{@const day = lineDate as FieldDef}
	{@const date = readCell(row, day)}
	{@const same = newer.filter((added) => readCell(added, day) === date)}
	<b class="shrink-0 font-semibold text-ink">
		{date === null || date === undefined
			? words.noDate
			: formatValue({ ...day, dateStyle: 'weekday' }, date)}
	</b>
	{#each lineSaid.filter((field) => !blank(readCell(row, field)) && !same.some( (added) => differs(field, row, added) )) as field (field.id)}
		<span class="flex min-w-0 shrink-0 items-center gap-1.5">
			<span class="text-ink-3">{field.name}</span>
			<CellValue {field} value={readCell(row, field)} stars />
		</span>
	{/each}
{/snippet}

{#snippet dayLine(first: number, line: number)}
	{@const row = rows[first]}
	{@const date = readCell(row, lineDate as FieldDef)}
	<tr aria-rowindex={line + 2} data-day={date ?? ''}>
		<td
			colspan={fields.length + 2}
			class="sticky z-15 h-line border-b border-b-rule bg-band p-0 text-sm"
			style="top: {headRoom}px"
		>
			<div
				class="sticky left-0 flex h-line items-center gap-4 overflow-hidden pr-4 pl-17"
				style="width: {viewWidth}px"
			>
				{@render daySaid(row)}
			</div>
		</td>
	</tr>
{/snippet}

{#snippet subtotal(field: FieldDef, figure: string, extra: string)}
	{@const total = view.config.totals?.[field.id]}
	<span
		class="font-medium text-ink tabular-nums {extra}"
		title={total === undefined ? undefined : ruleWords.total(ruleWords.totals[total], field.name)}
	>
		{figure}
	</span>
{/snippet}

{#snippet dataCell(row: Rec | null, r: number, field: FieldDef, c: number)}
	{@const inRange = r >= top && r <= bottom && c >= left && c <= right}
	{@const isActive = r === headRow && c === headCol}
	{@const key = row?.id ?? BLANK}
	{@const isEditing = editing?.row === key && editing.field === field.id}
	{@const value = row === null ? null : cellValue(row, field, computed)}
	{@const numeric = (isNumeric(field.type) && field.type !== 'rating') || field.type === 'formula'}
	{@const painted = cellPaint(row, field)}
	<td
		id={cellId(r, c)}
		data-r={r}
		data-c={c}
		data-paint={painted === undefined ? undefined : ''}
		style={painted}
		aria-colindex={c + 2}
		aria-selected={inRange}
		aria-readonly={locked.has(field.id) || undefined}
		data-enters={row === null || undefined}
		aria-labelledby={c === 0 ? `${cellId(r, c)}-value` : undefined}
		class="h-cell border-r border-b border-b-rule p-0 {c === 0
			? 'sticky left-14 z-10 border-r-rule-strong bg-raised'
			: 'relative border-r-rule-col'}"
	>
		<div
			id={c === 0 ? `${cellId(r, c)}-value` : undefined}
			class="absolute inset-0 flex items-center overflow-hidden px-3 transition-colors motion-slow {lit ===
			field.id
				? 'bg-selected'
				: ''} {numeric ? 'justify-end' : ''} {field.type === 'check'
				? 'justify-center'
				: ''} {field.type === 'formula' ? 'text-ink-3' : ''} {inRange && isRange
				? 'bg-selected'
				: row !== null && fresh.get(row.id) === 'written'
					? 'bg-tint-2'
					: 'group-hover:bg-tint'} {row !== null && fresh.get(row.id) === 'added'
				? 'animate-lit'
				: ''} {isActive ? `ring-2 ring-inset ${focused ? 'ring-accent' : 'ring-edge'}` : ''}"
		>
			{#if field.type === 'check'}
				<span class="flex size-4 items-center justify-center rounded-box ring-1 ring-edge">
					<CellValue {field} {value} />
				</span>
			{:else if row === null && isDated(field.type)}
				<span class="truncate text-ink-3">{formatValue(field, freshValue(field))}</span>
			{:else if field.type === 'rating' && value == null}
				<span class="flex opacity-0 group-hover:opacity-100 {isActive ? 'opacity-100' : ''}">
					<Rating {...ratingScale(field)} value={null} size="sm" />
				</span>
			{:else if row === null && field.type !== 'formula'}
				<span class="truncate text-ink-3">{field.name}</span>
			{:else if row !== null && columns[c].fold?.pair !== undefined}
				{@const said = pairText(row, columns[c])}
				{#if said !== null}
					<span class="truncate text-ink">
						{said.factors} <span class="text-ink-3">= {said.total}</span>
					</span>
				{/if}
			{:else}
				<CellValue {field} {value} wrap={tall} stars />
			{/if}
			{#if row !== null && hit?.r === r && hit.c === c && hit.field.id !== field.id}
				<span class="ml-2 shrink-0 rounded-box bg-selected px-1.5">
					<CellValue field={hit.field} value={readCell(row, hit.field)} />
				</span>
			{/if}
		</div>
		{#if c === 0 && row !== null && !isEditing}
			<button
				type="button"
				class="absolute top-1/2 right-1 z-5 flex size-6.5 -translate-y-1/2 items-center justify-center rounded-box bg-band text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 {focus} {isActive
					? 'pointer-coarse:opacity-100'
					: 'pointer-coarse:pointer-events-none'}"
				aria-label={words.openRow}
				onpointerdown={(event) => event.stopPropagation()}
				onmousedown={(event) => {
					event.stopPropagation();
					event.preventDefault();
				}}
				onclick={(event) => {
					event.stopPropagation();
					openRow(row.id);
				}}
			>
				<Icon name="open" class="size-3.5" />
			</button>
		{/if}
		{#if row !== null && !covered && offerAt?.scope === key && offerAt.field === field.id}
			{@const offer = offerOf(key, field.id)}
			{#if offer !== null && offer.text !== initialDraft(field, row)}
				<CellOffer
					label={field.name}
					text={offer.text}
					onback={() => (shelvedAt = head)}
					onreplace={() => takeOffer(key, field)}
					ondismiss={() => dropOffer(key, field.id)}
				/>
			{/if}
		{/if}
		{#if isEditing && editing !== null}
			{#if field.type === 'choice' || field.type === 'choices' || field.type === 'link'}
				{@const target = editing}
				<GridPicker
					label={field.name}
					options={pickerOptions(field)}
					value={typeof value === 'string' ? value : null}
					values={field.type === 'choices' ? (Array.isArray(value) ? value.map(String) : []) : null}
					{seed}
					onquery={(typed) => (query = typed)}
					creatable={owned && hasChoices(field.type)}
					onpick={(picked, down, across) => {
						if (editing === target) settle(target, picked, down, across, false);
					}}
					onkeep={(down, across) => settle(target, undefined, down, across, false)}
					oncancel={() => {
						if (editing === target) cancelEdit();
					}}
				/>
			{:else if field.type === 'longtext'}
				<Textarea
					fixed
					{@attach (node: HTMLTextAreaElement) => {
						node.focus();
						node.setSelectionRange(node.value.length, node.value.length);
					}}
					class="absolute top-0 left-0 z-20 h-32 w-full min-w-64 resize-none bg-raised px-3 py-2 shadow-float ring-2 ring-accent outline-none ring-inset"
					aria-label={field.name}
					placeholder={field.name}
					autocomplete="off"
					value={draft}
					oninput={(event) => (draft = typedIn(event.currentTarget, draft))}
					onkeydown={ondraftkeydown}
					onblur={onfieldblur}
				/>
			{:else if drawer !== null}
				<div class="absolute inset-0 z-1 ring-2 ring-accent ring-inset" aria-hidden="true"></div>
			{:else}
				{@const marks = affixed(field) ? affixes(field) : null}
				<div
					bind:this={editorBox}
					class="absolute inset-y-0 -right-px left-0 z-1 flex h-full items-center bg-raised ring-2 ring-accent ring-inset"
				>
					{#if marks?.prefix}
						<span class="shrink-0 pl-3 text-ink-3" aria-hidden="true">{marks.prefix}</span>
					{/if}
					<Input
						bare
						{@attach (node: HTMLInputElement) => {
							node.focus();
							// A number is replaced more than edited; one opened by typing keeps what was typed.
							if (numeric && !editing?.typed) node.select();
							else node.setSelectionRange(node.value.length, node.value.length);
						}}
						class="h-full min-w-0 flex-1 bg-transparent px-3 outline-none {numeric
							? 'text-right'
							: ''} {marks?.prefix ? 'pl-1' : ''} {marks?.suffix ? 'pr-1' : ''}"
						aria-label={field.name}
						placeholder={field.name}
						inputmode={numeric && field.type !== 'duration' ? 'decimal' : undefined}
						enterkeyhint="done"
						autocomplete="off"
						role={named ? 'combobox' : undefined}
						aria-autocomplete={named ? 'list' : undefined}
						aria-expanded={named ? offered.length > 0 : undefined}
						aria-controls={named ? `${uid}-suggestions` : undefined}
						aria-activedescendant={activeSuggestion}
						value={draft}
						oninput={(event) => {
							draft = typedIn(event.currentTarget, draft);
							if (named === undefined) return;
							listOpen = true;
							outside.ask(named, draft);
						}}
						onkeydown={ondraftkeydown}
						onblur={onfieldblur}
					/>
					{#if marks?.suffix}
						<span class="shrink-0 pr-3 text-ink-3" aria-hidden="true">{marks.suffix}</span>
					{/if}
				</div>
				{#if named && offered.length > 0 && editorBox}
					{@const source = named}
					<SuggestList
						bind:this={suggestions}
						bind:active={activeSuggestion}
						anchor={editorBox}
						sources={offered}
						credit={outside.source === null ? '' : outside.credit}
						label={source.name}
						id="{uid}-suggestions"
						onpick={(option) => pickName(source, option)}
						onclose={() => (listOpen = false)}
					/>
				{/if}
				{#if isDated(field.type) && editorBox}
					{@const target = editing}
					{@const typed = cellReader(app.ws)(field, draft)}
					<CalendarPopover
						anchor={editorBox}
						value={typeof typed === 'string' ? typed : typeof value === 'string' ? value : null}
						onpick={(day) => {
							if (editing === target) settle(target, dayPicked(field, value, day), 0, 0, false);
						}}
					/>
				{/if}
			{/if}
		{/if}
		{#if r === bottom && c === right && row !== null && editing === null && filling === null && edits}
			<div
				aria-hidden="true"
				class="absolute -right-1 -bottom-1 z-5 size-2 cursor-crosshair bg-accent ring-2 ring-raised pointer-coarse:hidden"
				onpointerdown={onfilldown}
			></div>
		{/if}
	</td>
{/snippet}

<div bind:this={panel} class="relative flex h-full flex-col">
	<Textarea
		fixed
		bind:ref={catcher}
		class="pointer-events-none fixed top-0 left-0 size-px opacity-0"
		aria-hidden="true"
		tabindex={-1}
		oncopy={(event) => oncatchercopy(event)}
		oncut={(event) => oncatchercopy(event, true)}
		onpaste={oncatcherpaste}
	/>
	{#if finding}
		<div
			class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-rule px-3 py-1.5"
		>
			<div class="flex min-w-0 flex-1 items-center gap-1 sm:max-w-sm">
				<Input
					bind:ref={findInput}
					class="min-w-0 flex-1"
					aria-label={words.find}
					placeholder={words.find}
					autocomplete="off"
					spellcheck="false"
					bind:value={needle}
					oninput={() => {
						found = -1;
						stepFind(1);
					}}
					onkeydown={onfindkeydown}
				/>
				<span
					class="shrink-0 px-1 text-sm text-ink-3 tabular-nums max-sm:hidden"
					aria-live="polite"
				>
					{needle.trim() === ''
						? ''
						: matches.length === 0
							? words.noMatch
							: words.matchOf(found + 1, matches.length)}
				</span>
				<IconButton
					icon="arrow-up"
					class="max-sm:hidden"
					label={words.previousMatch}
					disabled={matches.length === 0}
					onclick={() => stepFind(-1)}
				/>
				<IconButton
					icon="arrow-down"
					class="max-sm:hidden"
					label={words.nextMatch}
					disabled={matches.length === 0}
					onclick={() => stepFind(1)}
				/>
			</div>
			{#if replacing}
				<div
					class="order-last flex min-w-0 basis-full items-center gap-1 sm:order-none sm:max-w-sm sm:flex-1 sm:basis-auto"
				>
					<Input
						class="min-w-0 flex-1"
						aria-label={words.replaceWith}
						placeholder={words.replaceWith}
						autocomplete="off"
						spellcheck="false"
						bind:value={replacement}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								replaceAll();
							} else if (event.key === 'Escape') {
								event.preventDefault();
								closeFind();
							}
						}}
					/>
					<Button variant="secondary" disabled={matches.length === 0} onclick={replaceAll}>
						{words.replaceAll}
					</Button>
				</div>
			{/if}
			<IconButton icon="x" label={common.close} class="sm:ml-auto" onclick={closeFind} />
		</div>
	{/if}
	{#if wide.current}
		<div class="relative flex min-h-0 flex-1 flex-col" bind:offsetHeight={outerHeight}>
			<div
				bind:this={scroller}
				bind:clientHeight={viewHeight}
				bind:clientWidth={viewWidth}
				class="relative min-h-0 flex-1 overflow-auto text-cell"
				style="scroll-padding-left: {stickyEnd}px"
				inert={desk}
				{onscroll}
			>
				<div class="relative">
					<table
						bind:this={table}
						role="grid"
						tabindex="0"
						aria-rowcount={total + 1}
						aria-colcount={fields.length + 1}
						aria-activedescendant={head !== null &&
						layout.lineOf(headRow) >= start &&
						layout.lineOf(headRow) < end
							? cellId(headRow, headCol)
							: undefined}
						class="table-fixed border-separate border-spacing-0 select-none"
						style="outline: none; width: {(lefts.at(-1) as number) + endWidth}px"
						onfocus={() => {
							focused = true;
							if (head === null) select(0, 0);
						}}
						onblur={() => (focused = false)}
						{onkeydown}
						onpointerdown={onbodypointerdown}
						onmousedown={onbodymousedown}
						onclick={onbodyclick}
						oncontextmenu={onbodycontextmenu}
					>
						<colgroup>
							<col style="width: {NUMBER_WIDTH}px" />
							{#each fields as field, index (field.id)}
								<col style="width: {widths[index]}px" />
							{/each}
							<col style="width: {endWidth}px" />
						</colgroup>
						<thead>
							<tr aria-rowindex={1}>
								<th
									class="sticky top-0 left-0 z-30 border-r border-b border-r-rule-col border-b-rule-strong bg-raised"
									aria-hidden="true"
								></th>
								{#each fields as field, index (field.id)}
									{@const numeric =
										(isNumeric(field.type) && field.type !== 'rating') || field.type === 'formula'}
									{@const sortKey = sortOf(field)}
									{@const sorted = sortKey?.dir ?? null}
									<th
										scope="col"
										aria-colindex={index + 2}
										aria-label={columns[index].fold === undefined
											? undefined
											: columnName(columns[index])}
										aria-sort={sorted === 'asc'
											? 'ascending'
											: sorted === 'desc'
												? 'descending'
												: undefined}
										class="sticky top-0 h-line border-r border-b border-b-rule-strong bg-raised p-0 text-sm font-medium text-ink-3 {index ===
										0
											? 'left-14 z-30 border-r-rule-strong'
											: 'z-20 border-r-rule-col'} {columnDrag?.field === field.id
											? 'text-ink'
											: ''}"
									>
										{#if renaming === field.id}
											<Input
												{@attach (node: HTMLInputElement) => {
													node.focus();
													node.select();
												}}
												class="absolute inset-0 h-full rounded-none font-medium"
												aria-label={naming?.field === field.id
													? words.columnName
													: words.nameOf(field.name)}
												placeholder={naming?.field === field.id ? names.field : field.name}
												autocomplete="off"
												bind:value={renameDraft}
												onkeydown={(event) => {
													if (event.key === 'Enter') {
														event.preventDefault();
														renameField(field);
													} else if (event.key === 'Escape') {
														event.preventDefault();
														cancelRename();
													}
												}}
												onblur={() => {
													if (renaming === field.id) renameField(field);
												}}
											/>
										{:else if readOnly}
											<span
												class="absolute inset-0 flex items-center px-3 whitespace-nowrap {numeric
													? 'justify-end'
													: field.type === 'check'
														? 'justify-center'
														: ''}"
											>
												<span class="min-w-0 truncate">{columnName(columns[index])}</span>
											</span>
										{:else}
											{@const column = columns[index]}
											{@const names = hiddenIn(column)}
											<div class="absolute inset-0 flex {numeric ? 'justify-end' : ''}">
												<Tooltip
													text={owned ? words.renameHint : undefined}
													shortcut={keys('alt', '↓')}
												>
													{#snippet children(tip)}
														<button
															{...mergeProps(tip, {
																onpointerdown: (event: PointerEvent) => onheaderdown(event, field),
																onclick: (event: MouseEvent) => openMenu(event, field),
																oncontextmenu: (event: MouseEvent) => {
																	event.preventDefault();
																	openMenu(event, field);
																}
															})}
															type="button"
															class="flex min-w-0 items-center gap-1 px-3 whitespace-nowrap transition-colors motion hover:text-ink {coverRules} {names.length >
															0
																? 'max-w-full shrink-0 pr-1.5!'
																: 'flex-1'} {numeric
																? 'justify-end'
																: field.type === 'check'
																	? 'justify-center'
																	: ''}"
														>
															{#if field.type === 'formula' && !columns[index].fold?.pair}<span>
																	ƒ
																</span>{/if}
															{#if edits && locked.has(field.id)}<Icon
																	name="lock"
																	class="size-3"
																/>{/if}
															<span class="flex min-w-0 items-center">
																<span class="min-w-0 truncate">{columnName(columns[index])}</span>
																{#if sortKey !== null}
																	<span class="-mr-3 flex shrink-0 items-center">
																		<Icon
																			name={sortKey.dir === 'asc' ? 'arrow-up' : 'arrow-down'}
																			class="size-3"
																		/>
																		{#if sortKeys.length > 1}
																			<span
																				aria-hidden="true"
																				class="text-sm text-ink-3 tabular-nums"
																			>
																				{sortKey.level + 1}
																			</span>
																		{/if}
																	</span>
																{/if}
															</span>
														</button>
													{/snippet}
												</Tooltip>
												{#if names.length > 0 && column.fold !== undefined}
													{@const fold = column.fold}
													<button
														type="button"
														class="min-w-0 truncate pr-3 text-left font-normal transition-colors motion hover:text-ink {focus}"
														aria-label={words.showFolded(names)}
														title={words.showFolded(names)}
														onclick={() => spread(fold)}
													>
														{names.join(', ')}
													</button>
												{/if}
											</div>
										{/if}
										{#if !readOnly}
											<Tooltip shortcut="{keys('alt', 'shift', '←')} {keys('alt', 'shift', '→')}">
												{#snippet children(tip)}
													<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
													<div
														{...mergeProps(tip, {
															onpointerdown: (event: PointerEvent) =>
																onresizedown(event, field, index),
															ondblclick: () => refit(field)
														})}
														aria-hidden="true"
														tabindex={-1}
														class="absolute inset-y-0 right-0 w-2 cursor-col-resize touch-none hover:bg-tint-2 pointer-coarse:hidden"
													></div>
												{/snippet}
											</Tooltip>
										{/if}
									</th>
								{/each}
								<th
									class="sticky top-0 z-20 border-b border-rule-strong bg-raised p-0"
									aria-hidden={(!owned && hiddenFields.length === 0) || undefined}
								>
									<div class="absolute inset-0 flex">
										{#if hiddenFields.length > 0}
											<button
												bind:this={hiddenAnchor}
												type="button"
												class="flex w-14 shrink-0 items-center justify-center gap-1 text-sm font-normal text-ink-3 tabular-nums transition-colors motion hover:text-ink {coverRules}"
												aria-label={words.hiddenColumns}
												aria-haspopup="menu"
												title={words.hiddenColumns}
												onclick={() => (hiddenMenu = !hiddenMenu)}
											>
												<Icon name="eye-off" />
												{hiddenFields.length}
											</button>
										{/if}
										{#if owned}
											<button
												type="button"
												class="flex flex-1 items-center justify-center text-ink-3 transition-colors motion hover:text-ink {coverRules}"
												aria-label={fieldWords.addField}
												title={fieldWords.addField}
												onclick={() => addColumn()}
											>
												<Icon name="plus" />
											</button>
										{/if}
									</div>
								</th>
							</tr>
							{#if saidLine}
								<tr>
									<td
										colspan={fields.length + 2}
										class="sticky top-line z-20 h-line border-b border-b-rule-strong bg-band p-0 text-sm font-normal"
									>
										<div
											class="sticky left-0 flex h-line items-center gap-4 overflow-x-auto pr-4 pl-17 whitespace-nowrap"
											style="width: {viewWidth}px"
										>
											{@render onceLine()}
										</div>
									</td>
								</tr>
							{/if}
						</thead>
						<tbody data-tall={tall || undefined}>
							{#if start > 0}
								<tr
									aria-hidden="true"
									style="height: {layout.tops[start] - (dayAbove === undefined ? 0 : headHeight)}px"
								>
									<td colspan={fields.length + 2} class="p-0"></td>
								</tr>
								{#if dayAbove !== undefined}
									{@render dayLine(dayAbove, start - 1)}
								{/if}
							{/if}
							{#each visible as line, offset ('group' in line ? `group:${groups?.[line.group].key}` : 'day' in line ? `day:${rows[line.day].id}` : rows[line.row].id)}
								{#if 'group' in line}
									{@render groupHeader(line.group, start + offset)}
								{:else if 'day' in line}
									{@render dayLine(line.day, start + offset)}
								{:else}
									{@render dataRow(rows[line.row], line.row, start + offset)}
								{/if}
							{/each}
							{#if end < total}
								<tr aria-hidden="true" style="height: {layout.height - layout.tops[end]}px">
									<td colspan={fields.length + 2} class="p-0"></td>
								</tr>
							{/if}
							{#if rows.length === 0 && filters.length > 0}
								<tr>
									<td colspan={fields.length + 2} class="border-b border-rule p-0">
										<div class="sticky left-0 flex w-max flex-col items-start gap-3 py-4 pl-5">
											<p class="text-ink-3">{words.noRows}</p>
											<Button variant="secondary" onclick={stopFiltering}>
												{words.stopFiltering}
											</Button>
										</div>
									</td>
								</tr>
							{/if}
							{#if showBlank && !blankOpen}
								<tr class="group" aria-rowindex={total + 1}>
									<td
										role="rowheader"
										class="sticky left-0 z-10 h-line border-r border-b border-r-rule-col border-b-rule bg-raised p-0"
									>
										<button
											type="button"
											class="absolute inset-0 flex items-center justify-center text-ink-3 transition-colors motion group-hover:bg-tint hover:text-ink {coverRules}"
											aria-label={words.newRow}
											onclick={() => {
												rowId = null;
												beside = false;
												rowOpen = true;
											}}
										>
											<Icon name="plus" class="size-3" />
										</button>
									</td>
									<td colspan={fields.length + 1} class="h-line border-b border-rule p-0">
										<button
											type="button"
											class="sticky left-14 flex h-line items-center px-3 text-ink-3 transition-colors motion group-hover:text-ink hover:text-ink {focus}"
											onclick={openBlank}
											data-enters
										>
											{words.newRow}
										</button>
									</td>
								</tr>
							{:else if showBlank}
								<tr class="group" aria-rowindex={total + 1}>
									<td
										role="rowheader"
										class="sticky left-0 z-10 h-cell border-r border-b border-r-rule-col border-b-rule bg-raised p-0"
									>
										<button
											type="button"
											class="absolute inset-0 flex items-center justify-center text-ink-3 transition-colors motion group-hover:bg-tint hover:text-ink {coverRules}"
											aria-label={words.newRow}
											onclick={() => {
												rowId = null;
												beside = false;
												rowOpen = true;
											}}
										>
											<Icon name="plus" class="size-3" />
										</button>
									</td>
									{#each fields as field, c (field.id)}
										{@render dataCell(null, rows.length, field, c)}
									{/each}
									<td class="border-b border-rule" aria-hidden="true"></td>
								</tr>
							{/if}
						</tbody>
						{#if totalled}
							<tfoot>
								<tr>
									<td
										class="sticky bottom-0 left-0 z-30 h-line border-t border-r border-t-rule-strong border-r-rule-col bg-band p-0"
										aria-hidden="true"
									></td>
									{#each fields as field, index (field.id)}
										{@const numeric =
											(isNumeric(field.type) && field.type !== 'rating') ||
											field.type === 'formula'}
										{@const total = view.config.totals?.[field.id]}
										{@const figure = figures.get(field.id)}
										<td
											class="sticky bottom-0 h-line border-t border-r border-t-rule-strong bg-band p-0 {index ===
											0
												? 'left-14 z-30 border-r-rule-strong'
												: 'z-20 border-r-rule-col'}"
										>
											<button
												type="button"
												data-total={field.name}
												class="group/total flex size-full min-w-0 items-center gap-1.5 px-3 text-sm text-ink-3 transition-colors motion hover:text-ink {numeric
													? 'justify-end'
													: ''} {focus}"
												aria-label={total === undefined
													? `${ruleWords.calculate} ${field.name}`
													: undefined}
												title={total === undefined
													? undefined
													: ruleWords.total(ruleWords.totals[total], field.name)}
												onclick={(event) => {
													totalAnchor = event.currentTarget;
													totalField = field.id;
													totalOpen = true;
												}}
											>
												{#if total !== undefined && figure !== undefined}
													<!-- Reversed and wrapping: a label with no room drops out of sight whole. -->
													<span
														class="flex h-full min-w-0 flex-1 flex-row-reverse flex-wrap content-start gap-x-1.5 overflow-hidden {numeric
															? 'justify-start'
															: 'justify-end'}"
													>
														<span
															class="block h-full max-w-full content-center truncate font-medium text-ink tabular-nums"
														>
															{figure}
														</span>
														<span class="flex h-full items-center whitespace-nowrap">
															{ruleWords.totals[total]}
														</span>
													</span>
												{:else}
													<span
														class="flex items-center gap-1 opacity-0 group-hover/total:opacity-100 group-focus-visible/total:opacity-100 pointer-coarse:opacity-100"
													>
														<Icon name="sigma" class="size-3.5" /><span
															class="pointer-coarse:hidden"
														>
															{ruleWords.calculate}
														</span>
													</span>
												{/if}
											</button>
										</td>
									{/each}
									<td class="sticky bottom-0 z-20 border-t border-rule-strong bg-band"></td>
								</tr>
							</tfoot>
						{/if}
					</table>
					{#if isRange && head !== null}
						<div
							aria-hidden="true"
							class="pointer-events-none absolute ring-1 ring-accent ring-inset"
							style="left: {lefts[left]}px; top: {headRoom + layout.yOf(top)}px; width: {lefts[
								right + 1
							] - lefts[left]}px; height: {layout.yOf(bottom) + rowHeight - layout.yOf(top)}px"
						></div>
					{/if}
					{#if filling !== null}
						<div
							aria-hidden="true"
							class="pointer-events-none absolute z-15 border border-dashed border-accent"
							style="top: {headRoom + layout.yOf(filling.top)}px; left: {lefts[
								filling.left
							]}px; width: {lefts[filling.right + 1] - lefts[filling.left]}px; height: {layout.yOf(
								filling.bottom
							) +
								rowHeight -
								layout.yOf(filling.top)}px"
						></div>
					{/if}
					{#if columnDrag !== null}
						<div
							class="pointer-events-none absolute inset-y-0 z-40 w-0.5 bg-ink"
							style="left: {Math.max(
								lefts[columnDrag.at] ?? 0,
								columnDrag.at === 0 ? 0 : scrollLeft + stickyEnd
							)}px"
						></div>
					{/if}
				</div>
			</div>
			{#if !desk && (picked.length > 0 || summary !== null || filled > 0)}
				<div
					class="pointer-events-none absolute inset-x-0 z-40 flex h-line border-t border-rule-strong text-sm {totalled
						? ''
						: 'bg-band'}"
					style="bottom: {outerHeight - viewHeight}px"
				>
					{#if picked.length > 0}
						<div
							class="pointer-events-auto flex shrink-0 items-center gap-3 bg-band pr-2 pl-4"
							role="toolbar"
							aria-label={words.ticked(picked.length)}
						>
							<b class="font-semibold">{words.ticked(picked.length)}</b>
							{#if picked.length > 1 && picked.length <= COMPARABLE}
								<Button
									variant="secondary"
									class="h-6.5!"
									aria-pressed={comparing}
									onclick={() => (comparing = !comparing)}
								>
									{words.compare}
								</Button>
							{/if}
							{#if adds}
								<Button variant="ghost" class="h-6.5!" onclick={deleteTicked}>
									{common.delete}
								</Button>
							{/if}
							<IconButton icon="x" class="size-6.5!" label={words.untick} onclick={stopComparing} />
						</div>
					{/if}
					{#if summary !== null || filled > 0}
						<Calcs {summary} filling={filled} />
					{/if}
				</div>
			{/if}
		</div>
	{:else}
		<RowList
			fields={seen}
			all={allRows}
			{sections}
			{groupField}
			{paints}
			totals={figures}
			totalled={view.config.totals ?? {}}
			{subtotals}
			{computed}
			bind:needle
			searching={finding}
			filtered={filters.length > 0}
			onunfilter={stopFiltering}
			ticks={readOnly
				? []
				: fields.filter((field) => field.type === 'check' && !locked.has(field.id))}
			oncheck={toggleCheck}
			{unsaid}
			above={onceAbove}
			dayhead={daySaid}
			pairOf={productText}
			picked={ticking ? picked : null}
			onpick={pick}
			onopen={openRow}
			onmenu={openListMenu}
			onremove={adds
				? (id) => applyWithUndo(deleteRecords(app.ws, [id]), words.rowDeleted(1))
				: undefined}
			ontoggle={toggleGroup}
			onfield={openFieldMenu}
		/>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={desk ? 'absolute inset-0 z-50 flex bg-raised' : 'contents'}
		onkeydown={(event) => {
			if (!desk || event.key !== 'Escape' || event.defaultPrevented) return;
			event.preventDefault();
			rowOpen = false;
		}}
	>
		{#if desk}
			<RowIndex
				title={look?.title?.name ?? ''}
				{rows}
				current={rowId}
				{picked}
				{said}
				onopen={openRow}
				onpick={pick}
			/>
		{/if}
		<RowSheet
			bind:open={rowOpen}
			bind:rowId
			{tableId}
			{order}
			docked={beside && wide.current}
			blocks={folds ? blocks.map((block) => block.map((field) => field.id)) : undefined}
			onadded={unfoldFor}
			oncolumn={!wide.current ? openFieldMenu : undefined}
			unseen={wide.current || readOnly ? undefined : { fields: hiddenFields, show: unhide }}
		/>
	</div>
	{#if comparing && compared.length > 0}
		<RowCompare
			{tableId}
			rows={compared}
			fields={seen}
			title={look?.title}
			name={(row) => said(row).name}
			ondrop={pick}
			onclose={() => (comparing = false)}
		/>
	{/if}
	{#if !wide.current && picked.length > 0}
		<div
			class="flex h-12 shrink-0 items-center gap-2 border-t border-rule-strong bg-band pr-1 pl-4"
			role="toolbar"
			aria-label={words.ticked(picked.length)}
			data-foot
		>
			<b class="shrink-0 font-semibold">{words.ticked(picked.length)}</b>
			<span class="min-w-0 flex-1 truncate tabular-nums">{[...figures.values()][0] ?? ''}</span>
			{#if picked.length > 1 && picked.length <= COMPARABLE}
				<Button variant="secondary" onclick={() => (comparing = true)}>{words.compare}</Button>
			{/if}
			{#if adds}
				<Button variant="ghost" onclick={deleteTicked}>{common.delete}</Button>
			{/if}
			<IconButton icon="x" label={words.untick} onclick={stopComparing} />
		</div>
	{/if}
</div>

<svelte:window onkeydown={onwindowkeydown} onpointerdowncapture={renameOnSecondClick} />

<GridColumnMenu
	bind:open={menuOpen}
	anchor={menuAnchor}
	field={menuFieldDef}
	sorted={menuFieldDef === undefined ? null : (sortOf(menuFieldDef)?.dir ?? null)}
	{owned}
	hidden={hiddenFields}
	onshow={unhide}
	addable={menuFieldDef !== undefined && sortKeys.length > 0 && sortOf(menuFieldDef) === null}
	onaddsort={() => {
		if (menuFieldDef) addSort(menuFieldDef);
	}}
	panel={inApp}
	filter={liveFilter ?? quickText(menuField)}
	total={menuField === null ? null : (view.config.totals?.[menuField] ?? null)}
	grouped={menuField !== null && groupField?.id === menuField}
	ongroup={(group) => {
		if (menuField !== null) setConfig({ group: group ? menuField : null }, words.groupChanged);
	}}
	ontotal={(total) => {
		if (menuField !== null) setTotal(menuField, total);
	}}
	onsort={(dir) => {
		if (menuFieldDef) sortBy(menuFieldDef, dir);
	}}
	onfilter={(text) => (liveFilter = text)}
	onaction={columnAction}
	ontype={(type) => {
		const field = menuFieldDef;
		if (field === undefined) return;
		if (type === field.type) {
			// Picked, a type no longer follows the first value.
			if (field.auto) {
				const changes = updateRecord(app.ws, field.id, { auto: null });
				applyWithUndo(changes, fieldWords.changed(field.name));
			}
			return;
		}
		afterMenu = () => {
			fieldId = field.id;
			preset = { name: field.name, type };
			fieldOpen = true;
		};
	}}
	onCloseAutoFocus={onmenuclosed}
/>
{#if totalField !== null && wide.current}
	{@const field = fields.find((item) => item.id === totalField)}
	{#if field !== undefined}
		<Menu bind:open={totalOpen} anchor={totalAnchor} label={field.name} side="top">
			<MenuItem
				checked={view.config.totals?.[field.id] === undefined}
				onSelect={() => setTotal(field.id, null)}
			>
				{ruleWords.noTotal}
			</MenuItem>
			{#each totalsFor(field) as option (option)}
				<MenuItem
					checked={view.config.totals?.[field.id] === option}
					onSelect={() => setTotal(field.id, option)}
				>
					{ruleWords.totals[option]}
				</MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}
<div
	bind:this={pointAnchor}
	aria-hidden="true"
	class="pointer-events-none fixed size-0"
	style="left: {point.x}px; top: {point.y}px"
></div>
<Menu bind:open={hiddenMenu} anchor={hiddenAnchor} label={words.hiddenColumns} align="end">
	{#each hiddenFields as field (field.id)}
		<MenuItem
			icon={fieldIcon(field.type)}
			shortcut={words.show}
			onSelect={() => unhide([field.id])}
		>
			{field.name}
		</MenuItem>
	{/each}
</Menu>
<GridRowMenu
	bind:open={rowMenuOpen}
	anchor={pointAnchor}
	rows={rangeRows().length}
	cells={rangeRows().length * rangeFields().length}
	onopen={() => {
		openRow(rows[headRow]?.id ?? null);
	}}
	fixed={!adds}
	maps={menuMaps}
	// The phone's list runs newest first: its above is the table's below.
	oninsert={(below) => insertRow(!wide.current && sortKeys.length === 0 ? !below : below)}
	onduplicate={duplicateRange}
	ondelete={deleteRows}
	oncopy={() => void copyRange()}
	ontick={tickRange}
	keep={menuKeep}
	onCloseAutoFocus={onmenuclosed}
/>
<!-- After the row's sheet, to stand over it. -->
{#if owned && !wide.current}
	<AddField
		{tableId}
		at={insertAt}
		bind:open={
			() => shell.addingField,
			(open) => {
				shell.addingField = open;
				if (!open) insertAt = undefined;
			}
		}
	/>
{/if}
{#if formulaEdit !== null}
	{@const edited = app.ws.field(formulaEdit.field)}
	{#if edited !== undefined}
		<FormulaEditor
			field={edited}
			anchor={formulaEdit.anchor}
			typed={formulaEdit.typed}
			onclose={() => {
				formulaEdit = null;
				table?.focus({ preventScroll: true });
			}}
		/>
	{/if}
{/if}
{#if imageCell !== null}
	<ImageCell
		{...imageCell}
		onclose={() => {
			imageCell = null;
			table?.focus({ preventScroll: true });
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
				if (drawer === 'duration') keepDuration(target);
				else cancelEdit();
			}}
		>
			{#if drawer === 'date'}
				<DatePanel
					{field}
					label={field.name}
					value={drawerValue}
					onchoose={(next) => {
						if (editing === target) settle(target, next, 0, 0, false);
					}}
				/>
			{:else}
				<DurationInput
					{field}
					label={field.name}
					bind:value={drawerValue}
					onenter={() => {
						if (editing === target) keepDuration(target);
					}}
				/>
			{/if}
		</Drawer>
	{/if}
{/if}
<FieldSheet
	bind:open={fieldOpen}
	{tableId}
	{fieldId}
	{preset}
	onCloseAutoFocus={(event) => {
		event.preventDefault();
		table?.focus({ preventScroll: true });
	}}
/>
