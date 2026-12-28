<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { dropDraft, readDraft, writeDraft } from '#lib/client/drafts.ts';
	import { lightUp } from '#lib/client/assistant.svelte.ts';
	import { addedRow, openedForm, refused, typedIn } from '#lib/client/events.ts';
	import {
		editText,
		formatDate,
		formatNumber,
		formatValue,
		readValue
	} from '#lib/client/format.ts';
	import { fetchPicked, fillRow } from '#lib/client/lookup.svelte.ts';
	import { dropOffer, holdOffer, offerOf } from '#lib/client/offers.svelte.ts';
	import { choiceChanges, pickedValues, unwritten } from '#lib/client/picked.ts';
	import { rowsView } from '#lib/client/directory.svelte.ts';
	import { rowsUrl } from '#lib/client/nav.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { tick as buzz } from '#lib/client/haptics.ts';
	import { applyWithUndo, redoChange, showToast, undoChange } from '#lib/client/toast.svelte.ts';
	import { currentDay } from '#lib/client/today.svelte.ts';
	import {
		chartSetup,
		defaultMatch,
		entryFields,
		insertRows,
		deleteRecords,
		updateRow
	} from '#lib/core/actions.ts';
	import { blank, entryPlan, nextLine, sameValue, slots } from '#lib/core/entry.ts';
	import type { Plan, PlanLine } from '#lib/core/entry.ts';
	import {
		counterField,
		dayField,
		described,
		fold,
		doneBy,
		formOrder,
		hiddenDay,
		lastLike,
		measures,
		mostUsed,
		nextCount,
		steady,
		stepOf,
		suggest,
		titleOf
	} from '#lib/core/form.ts';
	import {
		nameOf,
		repeatsRows,
		sameName,
		sourceOptions,
		startValue,
		valueFor
	} from '#lib/core/options.ts';
	import type { Found } from '#lib/core/lookup.ts';
	import type { Change, ChoiceSource, FieldDef, Rec, Value, ViewDef } from '#lib/core/model.ts';
	import { isDated, isNumeric } from '#lib/core/model.ts';
	import { nowIso, ratingScale, todayIso } from '#lib/core/values.ts';
	import { createdAt } from '#lib/core/workspace.ts';
	import { grid as gridWords } from '#lib/i18n/grid.ts';
	import { table as tableWords } from '#lib/i18n/table.ts';
	import { common } from '#lib/i18n/common.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Input from '#lib/ui/Input.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Rows from '#lib/ui/Rows.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { swatch } from '#lib/ui/colors.ts';
	import Empty from '#lib/ui/Empty.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { roomy, wide as wideScreen } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Rating from '#lib/ui/Rating.svelte';
	import { swiped } from '#lib/ui/swipe.ts';
	import Stepper from '#lib/ui/Stepper.svelte';
	import { chip, chipOff, chipOn, focus, input, touchArea } from '#lib/ui/styles.ts';
	import Textarea from '#lib/ui/Textarea.svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	import CellValue from './CellValue.svelte';
	import DateInput from './DateInput.svelte';
	import { dayPicked, durationStep } from './dates.ts';
	import EntryKey from './EntryKey.svelte';
	import EntryOptions from './EntryOptions.svelte';
	import FieldInput from './FieldInput.svelte';
	import { shownRows } from './grid.ts';
	import { invalidText } from './invalid.ts';
	import ImageInput from './ImageInput.svelte';
	import Offers from './Offers.svelte';
	import RowSheet from './RowSheet.svelte';
	import Suggest from './Suggest.svelte';
	import type { Source, Suggestion } from './Suggest.svelte';
	import TypedOffer from './TypedOffer.svelte';

	let {
		tableId,
		view,
		docked = false,
		onclose
	}: {
		tableId: string;
		view: ViewDef;
		/** Its Add sits in the app's bottom bar on a phone. */
		docked?: boolean;
		/** Set where it stands beside the table, which lists what it logs. */
		onclose?: () => void;
	} = $props();

	const PAGE = 20;
	const KEPT_LINES = 200;
	const FREE = 'free';
	const BOXES = ':is(input,textarea)';
	const STEPPED = new Set(['number', 'currency', 'percent', 'duration']);
	const PICKS = new Set(['choice', 'choices', 'link']);
	const BOXED = new Set([...STEPPED, 'text', 'url', 'email', 'phone']);
	// What a planned line does not hand on: it is about that day, not about the set.
	const NOT_CARRIED = new Set(['rating', 'date', 'datetime', 'longtext', 'image']);

	type Draft = {
		offers?: Record<string, string[]>;
		edits: Record<string, Value>;
		texts: Record<string, string>;
		filled: Record<string, Value>;
		opened: string[];
		chosen: string | null;
		/** The day the form's date was picked on. */
		pickedOn?: string;
		/** What a plan showed in each field before it was typed over. */
		over?: Record<string, Value>;
		picks?: Picks;
		fresh?: string;
		/** Whether it holds more than picks a new row starts from. */
		said?: boolean;
		parked?: Record<string, Parked>;
		at?: number | null;
		stash?: Record<string, Typed>;
	};

	/** What was typed for a line another one stands in front of. */
	type Typed = Pick<Draft, 'edits' | 'texts' | 'over'>;

	/** What stood open for a day, its numbers typed and not added, while another day shows. */
	type Parked = Pick<Draft, 'edits' | 'texts' | 'chosen' | 'over' | 'fresh'> & {
		added: Record<string, Value>;
	};

	/** The choices picked by hand while logging a day's sets; null is one cleared. */
	type Picks = { day: string; values: Record<string, Value> };

	const all = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});
	const source = $derived.by(() => {
		void app.version;
		const source = view.config.source;
		if (source === undefined || app.ws.table(source.table) === undefined) return undefined;
		if (!all.some((field) => field.id === source.field)) return undefined;
		const gone = !all.some((field) => field.id === source.where?.equals);
		return source.where !== undefined && gone ? { ...source, where: undefined } : source;
	});
	const sourceField = $derived(all.find((field) => field.id === source?.field));
	const scopeField = $derived(all.find((field) => field.id === source?.where?.equals));
	const fields = $derived.by(() => {
		const asked = entryFields(all, view.config);
		const needed = [sourceField, scopeField].filter((field) => field !== undefined);
		return [...asked, ...needed.filter((field) => !asked.includes(field))];
	});
	// Picked once, these stay for the day: read back from the day's rows.
	const daily = $derived(
		new Set([...(view.config.daily ?? []), ...(scopeField === undefined ? [] : [scopeField.id])])
	);

	const logged = $derived.by(() => {
		void app.version;
		return app.ws.rows(tableId);
	});

	const keys = $derived(
		sourceField !== undefined
			? [sourceField]
			: (view.config.match ?? defaultMatch(fields, logged))
					.map((id) => fields.find((field) => field.id === id))
					.filter((field) => field !== undefined)
	);
	const keyIds = $derived(new Set(keys.map((field) => field.id)));
	const grouping = $derived(keys.length > 1 ? keys[0] : undefined);
	const items = $derived(grouping === undefined ? keys : keys.slice(1));
	// The row's day, whether or not the form shows it.
	const dayOfRows = $derived.by(() => {
		void app.version;
		const axes = app.ws
			.views(tableId)
			.filter((other) => other.type === 'chart')
			.map((other) => other.config.x);
		return dayField(all, logged, axes);
	});
	const dateField = $derived(
		fields.find((field) => field.id === dayOfRows?.id && !keyIds.has(field.id)) ??
			fields.find((field) => isDated(field.type) && !keyIds.has(field.id)) ??
			// Options from another table follow the day: it is picked there even when the form hides it.
			(source !== undefined &&
			dayOfRows !== undefined &&
			isDated(dayOfRows.type) &&
			!app.lockedFields(tableId).has(dayOfRows.id)
				? dayOfRows
				: undefined)
	);
	const readDay = $derived(dayOfRows ?? dateField);
	const others = $derived(
		fields.filter((field) => !keyIds.has(field.id) && field.id !== dateField?.id)
	);

	const today = $derived(currentDay());

	function dayOf(row: Rec): string {
		const value = readDay === undefined ? undefined : row.data[readDay.id];
		return typeof value === 'string' && value !== ''
			? value.slice(0, 10)
			: todayIso(new Date(createdAt(row)));
	}

	const ordered = $derived(
		[...logged].sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || createdAt(b) - createdAt(a))
	);

	const counter = $derived(counterField(others, items, logged, dayOf));
	const unscoped = $derived(others.filter((field) => field.id !== scopeField?.id));
	const title = $derived(titleOf(unscoped, logged));
	const measured = $derived(measures(others, logged, counter));
	const done = $derived(doneBy(others, ordered, counter));

	let edits = $state<Record<string, Value>>({});
	let texts = $state<Record<string, string>>({});
	let filled = $state<Record<string, Value>>({});
	let offers = $state<Record<string, string[]>>({});
	let opened = $state<string[]>([]);
	let chosen = $state<string | null>(null);
	// The line tapped among a source's; none leaves the boxes on the first empty one.
	let at = $state<number | null>(null);
	let stash = $state<Record<string, Typed>>({});
	// Where a table has no number for it, the line each row was added under.
	let placed = $state<Record<string, string>>(
		untrack(() => readDraft<Record<string, string>>(`line.${view.id}`) ?? {})
	);
	// The keys of the row just added, for the next one: held while the screen lasts, never in a draft.
	let added = $state<Record<string, Value>>({});
	// An undo may since have taken away a row one of them links to.
	const sticky = $derived.by((): Record<string, Value> => {
		void app.version;
		return Object.fromEntries(
			Object.entries(added).filter(
				([id, value]) =>
					app.ws.field(id)?.type !== 'link' || app.ws.live(String(value)) !== undefined
			)
		);
	});
	let left = $state<Record<string, boolean>>({});
	let showAll = $state(false);
	let limit = $state(PAGE);
	let unfolded = $state(false);
	let flashed = $state<string | null>(null);
	let rowOpen = $state(false);
	let rowId = $state<string | null>(null);
	let restored = $state(false);
	// Whether the unavailable button was tapped: it then says what is missing.
	let asked = $state(false);
	let pickedOn = $state('');
	// The logged row the boxes stand on; its changes are one step to undo.
	let editing = $state<string | null>(null);
	let editTexts = $state<Record<string, string>>({});
	let editGroup: number | null = null;
	// The row under correction before anything was typed: a picked address is compared with it.
	let editFrom: Rec['data'] = {};
	let pickWrote: Record<string, Value> = {};
	const edited = $derived.by((): Rec | undefined => {
		void app.version;
		return editing === null ? undefined : app.ws.live(editing);
	});
	let form = $state<HTMLElement>();
	let over: Record<string, Value> = {};
	let picks = $state<Picks>({ day: '', values: {} });
	let parked = $state<Record<string, Parked>>({});
	// The option picked that its linked table has no row for: logging it makes the row.
	let fresh = $state('');
	// The fields a page that died left typed, until they are typed in again.
	let kept = $state<string[]>([]);

	$effect(() => {
		if (restored || !app.ready) return;
		untrack(() => {
			const draft = readDraft<Draft>(`entry.${view.id}`);
			if (draft !== null) {
				// A draft from before pickedOn existed holds a date of unknown day: '0' lets it go.
				({ edits, texts, filled, opened, chosen, offers = {}, pickedOn = '0', fresh = '' } = draft);
				over = draft.over ?? {};
				picks = draft.picks ?? picks;
				parked = draft.parked ?? {};
				at = draft.at ?? null;
				stash = draft.stash ?? {};
				const typed = new Set([...Object.keys(edits), ...Object.keys(texts)]);
				kept = others.filter((field) => typed.has(field.id)).map((field) => field.id);
			}
			restored = true;
		});
	});

	$effect(() => {
		if (!restored) return;
		const typed =
			fresh !== '' ||
			Object.keys(edits).some(says) ||
			Object.keys(texts).some(says) ||
			Object.keys(filled).length > 0 ||
			Object.keys(parked).length > 0 ||
			Object.keys(stash).length > 0 ||
			(picks.day >= today && Object.keys(picks.values).length > 0);
		if (typed)
			writeDraft(`entry.${view.id}`, {
				edits,
				texts,
				filled,
				offers,
				opened,
				chosen,
				over,
				picks,
				pickedOn,
				fresh,
				parked,
				at,
				stash,
				said:
					Object.keys(parked).length > 0 ||
					Object.keys(stash).length > 0 ||
					Object.keys(filled).length > 0 ||
					unscoped.some((field) => (field.id in edits || field.id in texts) && says(field.id))
			});
		else dropDraft(`entry.${view.id}`);
	});

	const empty = (value: Value | undefined): boolean =>
		blank(value) || value === false || (Array.isArray(value) && value.length === 0);

	/** A box emptied again says nothing, unless a value stood there. */
	function says(id: string): boolean {
		if (!empty(edits[id]) || (texts[id] ?? '') !== '') return true;
		const field = others.find((other) => other.id === id);
		return field !== undefined && !empty(untouched(field));
	}

	let openOn = '';
	$effect(() => {
		const now = today;
		untrack(() => {
			if (openOn !== '' && openOn !== now) {
				editTexts = {};
				finish();
			}
			openOn = now;
		});
	});

	// A form left open overnight moves to the new day.
	$effect(() => {
		const id = dateField?.id;
		if (id === undefined || pickedOn === '' || pickedOn >= today) return;
		untrack(() => {
			delete edits[id];
			pickedOn = '';
		});
	});

	function pickDay(value: Value): void {
		if (dateField === undefined) return;
		if (edited) {
			if (value !== null) write({ [dateField.id]: value });
			return;
		}
		touch();
		const from = formDay;
		const open = [...keys, scopeField]
			.filter((field) => field !== undefined)
			.map((field) => ({
				id: field.id,
				value: keyIds.has(field.id) ? keyValue(field) : (edits[field.id] ?? carried(field))
			}));
		const under = scopeField && (edits[scopeField.id] ?? carried(scopeField));
		const before = fields
			.filter((field) => field.id === grouping?.id || daily.has(field.id))
			.map((field) => ({
				field,
				value: keyIds.has(field.id) ? keyValue(field) : (edits[field.id] ?? carried(field))
			}));
		if (value === null) delete edits[dateField.id];
		else edits[dateField.id] = value;
		pickedOn = value === null ? '' : todayIso();
		if (formDay === from) return;
		const other = before.some(({ field, value }) => {
			const own = field.id in held ? held[field.id] : dayValue(field);
			if (blank(value) || blank(own)) return false;
			return !sameName(nameOf(app.ws, field, own), nameOf(app.ws, field, value));
		});
		const back = parked[formDay];
		if (other || back !== undefined) {
			park(from, open);
			leaveDay();
			if (back !== undefined) unpark(back);
			return;
		}
		// What is typed goes with the day chosen.
		typedFor = undefined;
		// What was picked does too, unless that day already has its own.
		if (scopeField && !blank(under) && blank(carried(scopeField))) {
			picks = { day: formDay, values: { [scopeField.id]: under ?? null } };
		}
	}

	function park(day: string, open: { id: string; value: Value }[]): void {
		const numbers = others.filter((other) => STEPPED.has(other.type)).map((other) => other.id);
		if (!numbers.some((id) => !empty(edits[id]) || (texts[id] ?? '') !== '')) return;
		// Where there are lines, the numbers wait on theirs.
		if (lined()) shelve();
		const only = <T,>(from: Record<string, T>): Record<string, T> =>
			Object.fromEntries(Object.entries(from).filter(([id]) => numbers.includes(id)));
		const on = open.filter(({ value }) => !blank(value)).map(({ id, value }) => [id, value]);
		parked[day] = {
			edits: { ...Object.fromEntries(on), ...only(edits) },
			texts: only(texts),
			over: only(over),
			added,
			chosen,
			fresh
		};
	}

	function unpark(back: Parked): void {
		Object.assign(edits, back.edits);
		Object.assign(texts, back.texts);
		Object.assign(over, back.over);
		({ added, chosen, fresh = '' } = back);
		delete parked[formDay];
	}

	/** Drops what was open and filled for another day's session. */
	function leaveDay(): void {
		for (const field of [...keys, scopeField]) if (field !== undefined) delete edits[field.id];
		added = {};
		chosen = null;
		at = null;
		fresh = '';
		dropNumbers();
	}

	/** Where the planned value moved under a restored one, it shows and the typed one waits beside it. */
	$effect(() => {
		for (const id of kept) {
			const field = others.find((other) => other.id === id);
			if (field === undefined || sameValue(carried(field), over[id])) continue;
			untrack(() => setAside(field));
		}
	});

	function setAside(field: FieldDef): void {
		const value = edits[field.id] ?? null;
		const text = textOf(field);
		if (!sameValue(value, carried(field)) || unreadable(field)) {
			holdOffer(view.id, field.id, { text, value: unreadable(field) ? undefined : value });
		}
		delete edits[field.id];
		delete texts[field.id];
		delete over[field.id];
		kept = kept.filter((id) => id !== field.id);
	}

	/** The field is this screen's own from here: `over` is what it showed before. */
	function typing(field: FieldDef): void {
		// What is typed stays on its line, whatever arrives from elsewhere.
		if (source !== undefined) at ??= spot;
		else if (plan !== null && chosen === null) chosen = line?.planned?.id ?? null;
		if (!(field.id in edits) && !(field.id in texts)) over[field.id] = carried(field);
		if (kept.includes(field.id)) kept = kept.filter((id) => id !== field.id);
	}

	function takeOffer(field: FieldDef): void {
		const offer = offerOf(view.id, field.id);
		if (offer === null) return;
		dropOffer(view.id, field.id);
		if (offer.value === undefined) type(field, offer.text);
		else set(field, offer.value);
	}

	const formDay = $derived.by((): string => {
		const picked = dateField === undefined ? undefined : edits[dateField.id];
		return typeof picked === 'string' ? picked.slice(0, 10) : today;
	});
	const held = $derived(picks.day === formDay ? picks.values : {});
	// What the form's day could know: a past one knows nothing of the days after it.
	const known = $derived(
		formDay < today ? ordered.filter((row) => dayOf(row) <= formDay) : ordered
	);

	// The session a plan repeats: the one key chosen for you, since the plan carries it over.
	const latestGroup = $derived.by(() => {
		if (grouping === undefined) return null;
		const keyed = (row: Rec): boolean => !blank(row.data[grouping.id]);
		const latest =
			ordered.find((row) => keyed(row) && done(row)) ?? ordered.find((row) => keyed(row));
		const value = latest?.data[grouping.id] ?? null;
		return value !== null && planOf(value) !== null ? value : null;
	});

	const groupValue = $derived(
		grouping === undefined
			? null
			: grouping.id in edits
				? (edits[grouping.id] ?? null)
				: (sticky[grouping.id] ?? (formDay === today ? null : dayValue(grouping)) ?? latestGroup)
	);

	function planOf(value: Value): Plan | null {
		if (grouping === undefined || blank(value)) return null;
		return entryPlan(logged, {
			group: grouping,
			value,
			items,
			number: counter,
			placed,
			dayOf,
			today: formDay,
			done
		});
	}

	const plan = $derived(planOf(groupValue));

	const line = $derived.by((): PlanLine | undefined => {
		if (plan === null || chosen === FREE) return undefined;
		const open = plan.groups
			.flatMap((group) => group.lines)
			.find((candidate) => candidate.planned?.id === chosen && candidate.logged === null);
		return open ?? nextLine(plan);
	});

	const keeps = $derived.by(() => {
		void app.version;
		return view.config.keep ?? repeatsRows(app.ws, tableId, view.config);
	});

	// Only its keys tell what a row is about.
	const nameless = $derived(title === undefined && keys.length > 0);

	// A log of sets: the keys are what is being done, and the numbers are what it measures.
	const sets = $derived(
		source !== undefined || plan !== null || counter !== undefined || (keeps && nameless)
	);

	// The exercise under way, read from today's rows so that leaving the screen does not lose it.
	const current = $derived.by((): Rec | undefined => {
		if (!sets || line !== undefined) return undefined;
		return ordered.find(
			(row) =>
				dayOf(row) === formDay &&
				done(row) &&
				(grouping === undefined || sameValue(row.data[grouping.id], groupValue))
		);
	});

	function lined(): boolean {
		return source !== undefined || plan !== null;
	}

	/** Which line the boxes are typed for: '' while they stand on a logged row, or with no lines. */
	const lineKey = $derived.by((): string => {
		if (!lined() || edited) return '';
		if (source !== undefined) return JSON.stringify([formDay, fold(openName), spot]);
		return JSON.stringify([formDay, chosen === FREE ? FREE : line?.planned?.id]);
	});

	function keyValue(field: FieldDef): Value {
		if (edited) return edited.data[field.id] ?? null;
		if (field.id === grouping?.id) return groupValue;
		if (field.id in edits) return edits[field.id] ?? null;
		if (field.id === sourceField?.id) {
			return sticky[field.id] ?? valueFor(app.ws, field, openName);
		}
		if (line?.planned != null) return line.planned.data[field.id] ?? null;
		return (
			sticky[field.id] ??
			(daily.has(field.id) ? dayValue(field) : null) ??
			current?.data[field.id] ??
			null
		);
	}

	const picked = $derived(
		keys.flatMap((field) => {
			const value = keyValue(field);
			return blank(value) ? [] : [{ field, value }];
		})
	);

	function planValue(field: FieldDef): Value {
		return NOT_CARRIED.has(field.type) ? null : (line?.planned?.data[field.id] ?? null);
	}

	/** What the form's day last held in the field. */
	function dayValue(field: FieldDef): Value {
		const row = ordered.find((row) => dayOf(row) === formDay && !blank(row.data[field.id]));
		return row?.data[field.id] ?? null;
	}

	/** What a field shows before it is touched. */
	function carried(field: FieldDef): Value {
		const kept = sets || daily.has(field.id);
		if (kept && field.id in held) return held[field.id] ?? null;
		const planned = keeps || !STEPPED.has(field.type) ? planValue(field) : null;
		return (daily.has(field.id) ? dayValue(field) : null) ?? planned;
	}

	const scope = $derived.by((): string => {
		if (scopeField === undefined) return '';
		const value = scopeField.id in edits ? edits[scopeField.id] : carried(scopeField);
		return nameOf(app.ws, scopeField, value ?? null);
	});

	const optionOf = (row: Rec): string =>
		sourceField === undefined ? '' : nameOf(app.ws, sourceField, row.data[sourceField.id]);

	// The day's rows within the scope, newest first.
	const dayRows = $derived.by((): Rec[] => {
		if (source === undefined) return [];
		return ordered.filter(
			(row) =>
				dayOf(row) === formDay &&
				(scopeField === undefined ||
					sameName(nameOf(app.ws, scopeField, row.data[scopeField.id]), scope))
		);
	});

	const numberOf = (row: Rec): number =>
		Number(counter === undefined ? placed[row.id] : row.data[counter.id]);

	const rowsOf = (rows: Rec[], name: string): Rec[] =>
		rows.filter((row) => sameName(optionOf(row), name)).reverse();

	const picksSource = $derived.by((): string => {
		if (sourceField === undefined) return '';
		const value = edits[sourceField.id] ?? null;
		if (value === null && fresh !== '') return fresh;
		return nameOf(app.ws, sourceField, value ?? sticky[sourceField.id] ?? null);
	});

	// The source's options, then what the day holds besides them.
	const options = $derived.by(() => {
		void app.version;
		if (source === undefined) return [];
		const shown = shownRows(app.ws, source.table, app.computed(source.table));
		const listed = sourceOptions(app.ws, source, scope, shown);
		const corrected = edited === undefined ? '' : optionOf(edited);
		for (const name of [...dayRows.map(optionOf).reverse(), picksSource, corrected]) {
			if (name !== '' && !listed.some((option) => sameName(option.name, name))) {
				// With planned counts around, one chosen by hand has none and never ends.
				listed.push({ name, planned: source.count === undefined ? 1 : 0 });
			}
		}
		return listed.map((option) => {
			const mine = rowsOf(dayRows, option.name);
			// A set past the plan does not do one of the plan's.
			const done =
				option.planned > 0
					? slots(mine, numberOf).slice(0, option.planned).filter(Boolean).length
					: mine.length;
			return { ...option, done };
		});
	});

	const openName = $derived.by((): string => {
		// Emptying a number of the row being corrected must not move the form to another option.
		const corrected = edited === undefined ? '' : optionOf(edited);
		if (corrected !== '') return corrected;
		if (picksSource !== '') return picksSource;
		const latest = dayRows.length > 0 ? optionOf(dayRows[0]) : '';
		const unfinished = options.find((option) => option.done < option.planned);
		return latest || (unfinished ?? options.at(0))?.name || '';
	});
	const openedOption = $derived(options.find((option) => sameName(option.name, openName)));
	const todays = $derived(source === undefined ? [] : slots(rowsOf(dayRows, openName), numberOf));
	const lineCount = $derived.by((): number => {
		const planned = openedOption?.planned ?? 0;
		return Math.max(planned > 0 ? planned : todays.length + 1, todays.length, at ?? 0);
	});
	/** The line of the open option the boxes stand on, none once every one is logged. */
	const spot = $derived.by((): number | null => {
		if (edited) return todays.findIndex((row) => row?.id === edited.id) + 1 || null;
		if (at !== null && todays[at - 1] === undefined) return at;
		for (let line = 1; line <= lineCount; line += 1) {
			if (todays[line - 1] === undefined) return line;
		}
		return null;
	});
	const full = $derived(openedOption !== undefined && !edited && spot === null);
	const next = $derived.by(() => {
		if (!full || openedOption === undefined) return undefined;
		const from = options.indexOf(openedOption);
		return [...options.slice(from + 1), ...options.slice(0, from)].find(
			(option) => option.done < option.planned
		);
	});
	const finished = $derived(full && next === undefined);

	const countField = $derived.by(() => {
		void app.version;
		return source?.count === undefined ? undefined : app.ws.field(source.count);
	});
	// What a line is called comes from the columns that count them.
	const noun = $derived.by(() => {
		const one = counter?.name ?? countField?.name.replace(/s$/iu, '');
		if (source === undefined || one === undefined) return undefined;
		const many = countField?.name ?? `${one.replace(/s$/iu, '')}s`;
		const of = (count: number): string =>
			`${count} ${(count > 1 ? many : one).toLocaleLowerCase()}`;
		return { one, of };
	});

	/** The last day before the form's that the open option was done, its rows on their lines. */
	const before = $derived.by((): { day: string; lines: (Rec | undefined)[] } => {
		if (source === undefined || openName === '') return { day: '', lines: [] };
		const past = known.filter(
			(row) => dayOf(row) < formDay && done(row) && sameName(optionOf(row), openName)
		);
		const day = past.length === 0 ? '' : dayOf(past[0]);
		const rows = past.filter((row) => dayOf(row) === day).reverse();
		return { day, lines: slots(rows, numberOf) };
	});

	/** What the source's row says of the open option: its count, then what its rows start from. */
	const note = $derived.by((): { from: string; says: string } | undefined => {
		void app.version;
		const row = openedOption?.row;
		const from = source === undefined ? undefined : app.ws.table(source.table);
		if (source === undefined || row === undefined || from === undefined) return undefined;
		const values = (source.starts ?? [])
			.flatMap((start) => {
				const field = app.ws.field(start.from);
				const value = field && row.data[field.id];
				if (field === undefined || blank(value)) return [];
				const range = /^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*$/u.exec(String(value));
				const said = range ? words.between(range[1], range[2]) : formatValue(field, value);
				return [`${said} ${field.name.toLocaleLowerCase()}`];
			})
			.join(', ');
		const counted =
			noun && countField && !blank(row.data[countField.id]) ? noun.of(openedOption!.planned) : '';
		const says = counted && values ? words.planOf(counted, values) : counted || values;
		return says === '' ? undefined : { from: from.name, says };
	});

	/** The open option its linked table has no row for yet. */
	const pending = $derived(
		sourceField?.type === 'link' && sourceField.target !== null && blank(keyValue(sourceField))
			? openName
			: ''
	);
	const unpicked = $derived(
		keys.filter(
			(field) => blank(keyValue(field)) && !(pending !== '' && field.id === sourceField?.id)
		)
	);

	/** What the open option starts from when no row has said yet. */
	function startOf(field: FieldDef): Value {
		const start = source?.starts?.find((start) => start.field === field.id);
		const from = start === undefined ? undefined : app.ws.field(start.from);
		if (from === undefined || openedOption?.row === undefined) return null;
		return startValue(app.ws, field, from, openedOption.row.data[from.id]);
	}

	function shown(field: FieldDef): Value {
		if (edited) return edited.data[field.id] ?? null;
		if (field.id in edits) return edits[field.id] ?? null;
		if (field.id in filled) return filled[field.id] ?? null;
		return untouched(field);
	}

	const untouched = (field: FieldDef): Value => carried(field) ?? (keeps ? lastValue(field) : null);

	/** The last number, in grey, where filling it in would log one nobody read. */
	function hint(field: FieldDef): Value {
		if (keeps || edited || !STEPPED.has(field.type)) return null;
		return planValue(field) ?? lastValue(field);
	}

	/** A measure stays at what it was last time, so the next identical row is one tap. */
	function lastValue(field: FieldDef): Value {
		const started = source?.starts?.some((start) => start.field === field.id) === true;
		const measure =
			(STEPPED.has(field.type) || started) && !keyIds.has(field.id) && field.id !== counter?.id;
		// A folded field is out of sight: nothing is written into it unseen.
		if (!measure || !(headed || offered.includes(field))) return null;
		return reference?.data[field.id] ?? startOf(field);
	}

	const reference = $derived.by((): Rec | undefined => {
		if (line?.planned != null) return line.planned;
		// A blank key would match every row, and show another key's numbers.
		if ((sets || title === undefined) && items.some((field) => blank(keyValue(field)))) {
			return undefined;
		}
		const matched = items.map((field) => ({ field, value: keyValue(field) }));
		const newest = lastLike(
			known,
			done,
			matched,
			source !== undefined || title === undefined
				? undefined
				: { field: title, value: shown(title) }
		);
		if (source === undefined) return newest;
		// A line starts as the same one did last time.
		return before.lines[(spot ?? 1) - 1] ?? before.lines.findLast(Boolean) ?? newest;
	});

	// In a plan the boxes stand on one set, named above them.
	const heading = $derived(plan !== null && edited ? edited : (line?.planned ?? undefined));

	const count = $derived.by((): number | null => {
		if (counter === undefined) return null;
		if (source !== undefined) return spot ?? lineCount + 1;
		const planned = line?.planned?.data[counter.id];
		if (typeof planned === 'number') return planned;
		const same = logged.filter(
			(row) =>
				dayOf(row) === formDay &&
				items.every((field) => sameValue(row.data[field.id], keyValue(field)))
		);
		return nextCount(counter, same);
	});

	// A named thing leads with its name, its keys where the view puts them; sets lead with the keys.
	const headed = $derived(title !== undefined && !sets);

	// What nobody changes from set to set waits under "More".
	const folded = $derived.by((): Set<string> => {
		if (!sets) return new Set();
		const rest = unscoped.filter(
			(field) =>
				field.id !== counter?.id &&
				field.id !== title?.id &&
				field.type !== 'image' &&
				!measured.includes(field)
		);
		return steady(rest, ordered, keys, dayOf);
	});
	const unfoldedOnly = (field: FieldDef): boolean =>
		unfolded ||
		!folded.has(field.id) ||
		field.id in held ||
		field.id in edits ||
		field.id in texts ||
		offerOf(view.id, field.id) !== null;
	const offered = $derived(unscoped.filter(unfoldedOnly));

	const choicesCarried = $derived(
		offered.filter(
			(field) => (field.type === 'choice' || field.type === 'check') && !blank(planValue(field))
		)
	);
	// The row's name leads the form even when "last time" is read on it.
	const nameKey = $derived.by((): FieldDef | undefined => {
		void app.version;
		const name = app.ws.primaryField(tableId);
		return name?.type === 'text' ? keys.find((field) => field.id === name.id) : undefined;
	});
	const inputs = $derived(
		formOrder(
			headed ? fields.filter((field) => field.id !== dateField?.id) : offered,
			headed ? (nameKey ?? title) : title
		).filter(
			(field) =>
				field.id !== counter?.id &&
				field.type !== 'image' &&
				field.type !== 'longtext' &&
				field.type !== 'check' &&
				!choicesCarried.includes(field)
		)
	);
	const notes = $derived(offered.filter((field) => field.type === 'longtext'));
	const pictures = $derived(others.filter((field) => field.type === 'image'));
	const checks = $derived(offered.filter((field) => field.type === 'check'));

	/** Numbers that follow each other share a row, two by two. */
	const rows = $derived.by(() => {
		const out: FieldDef[][] = [];
		for (const field of inputs) {
			const last = out.at(-1);
			if (
				last !== undefined &&
				last.length === 1 &&
				STEPPED.has(field.type) &&
				STEPPED.has(last[0].type) &&
				(sets || last[0].type === field.type)
			) {
				last.push(field);
			} else {
				out.push([field]);
			}
		}
		return out;
	});

	const boxAfter = (field: FieldDef): boolean =>
		inputs
			.slice(inputs.indexOf(field) + 1)
			.some((other) => BOXED.has(other.type) && !keyIds.has(other.id));

	// A number's unit is said beside its box, so the box holds the number alone.
	function boxed(field: FieldDef, value: Value): string {
		if (typeof value !== 'number' || field.type === 'duration') return editText(field, value);
		return formatNumber(value, {
			edit: true,
			decimals: field.decimals ?? null,
			grouping: field.grouping !== false
		});
	}

	const typed = $derived(edited ? editTexts : texts);

	function textOf(field: FieldDef): string {
		if (field.id in typed) return typed[field.id];
		const value = shown(field);
		if (value === null) return '';
		return STEPPED.has(field.type) ? boxed(field, value) : editText(field, value);
	}

	const unreadable = (field: FieldDef): boolean =>
		field.id in typed && readValue(field, typed[field.id]) === undefined;

	const invalid = $derived(others.filter(unreadable));

	function type(field: FieldDef, text: string): void {
		if (edited) {
			editTexts[field.id] = text;
			const value = readValue(field, text);
			// Emptied, it may be about to be typed again: leaving the row writes that.
			if (value !== undefined && value !== null) write({ [field.id]: value });
			return;
		}
		touch();
		typing(field);
		texts[field.id] = text;
		edits[field.id] = readValue(field, text) ?? null;
		left[field.id] = false;
		if (field.id === title?.id) filled = offers = {};
	}

	function set(field: FieldDef, value: Value): void {
		if (edited) {
			delete editTexts[field.id];
			write({ [field.id]: value });
			return;
		}
		if (!sameValue(shown(field), value)) touch();
		typing(field);
		edits[field.id] = value;
		delete texts[field.id];
	}

	function step(field: FieldDef, direction: 1 | -1): void {
		const current = shown(field) ?? hint(field);
		if (field.type === 'duration') {
			set(field, durationStep(current, direction));
			return;
		}
		const base = typeof current === 'number' ? current : 0;
		const next = base + direction * stepOf(field, logged);
		set(field, Math.max(field.min ?? 0, Math.round(next * 1000) / 1000));
	}

	function sourcesOf(field: FieldDef): Source[] {
		const found = suggest(ordered, field, textOf(field));
		if (found.length === 0) return [];
		return [
			{
				name: words.alreadyLogged,
				options: found.map(({ value }) => ({
					key: value,
					label: value,
					detail: field.id === title?.id ? detailOf(field, value) : undefined
				}))
			}
		];
	}

	const fixed = $derived(new Set([counter?.id ?? '', readDay?.id ?? '']));

	function detailOf(field: FieldDef, name: string): string {
		const about = described(all, ordered, field, name, fixed);
		const parts: string[] = [];
		const worded = all.find((other) => other.id in about && !isNumeric(other.type));
		const number = all.find((other) => other.id in about && other.type === 'number');
		if (worded !== undefined) {
			parts.push(formatValue(worded, about[worded.id]));
		} else if (number !== undefined) {
			const value = formatValue(number, about[number.id]);
			parts.push(number.unit ? value : `${value} ${number.name}`);
		}
		const rated = others.find((other) => other.type === 'rating');
		if (rated !== undefined) {
			const row = ordered.find((other) => other.data[field.id] === name);
			const value = row?.data[rated.id];
			if (!blank(value)) parts.push(words.ratedBefore(formatValue(rated, value)));
		}
		return parts.join(', ');
	}

	async function focusAfter(field: FieldDef): Promise<void> {
		await tick();
		const boxes = [...(form?.querySelectorAll<HTMLElement>(BOXES) ?? [])];
		const here = boxes.findIndex((box) => box.id === `entry-${field.id}`);
		boxes[here + 1]?.focus();
	}

	function suggested(field: FieldDef, option: Suggestion): void {
		if (option.found !== undefined) {
			void pickedOutside(field, option.found);
			return;
		}
		if (edited && field.id === title?.id) {
			const about = described(all, ordered, field, option.key, fixed);
			delete editTexts[field.id];
			bring({ ...about, [field.id]: option.key });
			void focusAfter(field);
			return;
		}
		set(field, option.key);
		if (field.id !== title?.id) return;
		offers = {};
		filled = described(all, ordered, field, option.key, fixed);
		void focusAfter(field);
	}

	// The pick whose values are still on their way: a row added meanwhile gets them when they land.
	let picking: { field: FieldDef; found: Found } | null = null;

	/** What a pick says of the row being corrected goes into that row. */
	function bring(values: Record<string, Value>): void {
		for (const id of Object.keys(values)) delete editTexts[id];
		write(values);
	}

	async function pickedOutside(field: FieldDef, found: Found): Promise<void> {
		// Not what the box shows: that is what was typed to find the suggestion.
		const was = edited ? editFrom[field.id] : (filled[field.id] ?? untouched(field));
		set(field, found.title);
		if (edited) {
			const row = edited.id;
			void focusAfter(field);
			const item = await fetchPicked(field, found);
			if (item === null || app.ws.live(row)?.data[field.id] !== found.title) return;
			const data = unwritten(app.ws.live(row)?.data ?? {}, pickWrote);
			const { values } = pickedValues(app.ws, field, item, { ...data, [field.id]: was ?? null });
			if (editing !== row) applyWithUndo(updateRow(app.ws, row, values), tableWords.rowChanged);
			else {
				pickWrote = { ...pickWrote, ...values };
				bring(values);
			}
			return;
		}
		if (field.id === title?.id) filled = offers = {};
		const asked = { field, found };
		picking = asked;
		void focusAfter(field);
		const item = await fetchPicked(field, found);
		// A logged row under correction holds the boxes: the new row gets its values when added.
		if (picking !== asked || editing !== null) return;
		picking = null;
		if (item === null || shown(field) !== found.title) return;
		const held = Object.fromEntries(fields.map((one) => [one.id, shown(one)]));
		const picked = pickedValues(app.ws, field, item, {
			...unwritten({ ...filled, ...held }, pickWrote),
			[field.id]: was
		});
		pickWrote = { ...pickWrote, ...picked.values };
		offers = picked.offers;
		set(field, picked.values[field.id]);
		for (const [id, value] of Object.entries(picked.values)) {
			if (id === field.id) continue;
			delete edits[id];
			delete texts[id];
			filled[id] = value;
		}
	}

	const valueOf = (id: string): Value => {
		const field = fields.find((other) => other.id === id);
		return field === undefined ? (filled[id] ?? null) : shown(field);
	};
	function take(id: string, value: Value): void {
		const field = fields.find((other) => other.id === id);
		if (field !== undefined) return set(field, value);
		touch();
		filled[id] = value;
	}
	// Offers whose field has no box on screen are made under the name, with the field said.
	const loose = $derived(
		Object.keys(offers).filter((id) => !inputs.some((field) => field.id === id))
	);

	// What a suggestion filled that the form has no field for: said under the name, stored with the row.
	const unseen = $derived(
		all.filter(
			(field) => !edited && field.id in filled && !fields.some((other) => other.id === field.id)
		)
	);

	// The default argument reads `today`, so a shown date turns over at midnight.
	const stamp = (field: FieldDef, day: string = today): string =>
		field.type === 'datetime' ? nowIso() : day;

	const rowsHref = $derived.by(() => {
		void app.version;
		return rowsView(tableId) === undefined ? undefined : rowsUrl(tableId);
	});

	const ready = $derived.by(() => {
		if (invalid.length > 0) return false;
		if (sets) {
			return (
				unpicked.length === 0 &&
				measured.every((field) => !fields.includes(field) || !blank(shown(field)))
			);
		}
		if (nameKey !== undefined && !blank(keyValue(nameKey))) return true;
		if (title !== undefined) return !blank(shown(title));
		if (others.length === 0) return keys.length > 0 && unpicked.length === 0;
		return others.some((field) => !blank(shown(field)));
	});

	const why = $derived.by((): string => {
		if (ready) return '';
		if (invalid.length > 0) return words.unreadable(invalid.map((field) => field.name).join(', '));
		const wanted = sets
			? [...unpicked, ...measured.filter((field) => fields.includes(field) && blank(shown(field)))]
			: [title ?? others[0]].filter((field) => field !== undefined);
		return words.missing(wanted.map((field) => field.name).join(', '));
	});

	// A table filled by a source takes no rows from here: its history stays to open.
	const adds = $derived.by(() => {
		void app.version;
		return app.canAddRows(tableId);
	});

	// Opened beside the table, it is ready to be typed in.
	onMount(() => {
		if (onclose === undefined) return;
		void tick().then(() => form?.querySelector<HTMLElement>(BOXES)?.focus());
	});

	onMount(() => openedForm('form'));

	// The platform's double-tap timeout: a second tap sooner than this is the first one's double.
	const DOUBLE_TAP = 300;
	// Just after the button did something, unless the form was touched since: it shows it takes no tap.
	let settling = $state(false);
	let settled: ReturnType<typeof setTimeout> | undefined;

	function settle(wait = DOUBLE_TAP): void {
		settling = true;
		clearTimeout(settled);
		settled = setTimeout(() => (settling = false), wait);
	}

	function touch(): void {
		settling = false;
		typedIn('form');
	}

	// What each box held before it was typed into, since the form last filled it.
	let typedOver = new WeakMap<EventTarget, string>();
	const isBox = (box: EventTarget | null): box is HTMLInputElement | HTMLTextAreaElement =>
		box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement;

	function onbeforeinput({ target }: Event): void {
		if (isBox(target) && !typedOver.has(target)) typedOver.set(target, target.value);
	}

	let fading: ReturnType<typeof setTimeout> | undefined;

	let typedFor: string | undefined;

	/** Takes what is typed out of the boxes, to wait on its line. */
	function shelve(line = typedFor): void {
		const mine = others.filter(
			(field) => field.id !== scopeField?.id && !daily.has(field.id) && field.id !== counter?.id
		);
		const taken: Required<Typed> = { edits: {}, texts: {}, over: {} };
		for (const { id } of mine) {
			if (id in edits) taken.edits[id] = edits[id];
			if (id in texts) taken.texts[id] = texts[id];
			if (id in over) taken.over[id] = over[id];
			delete edits[id];
			delete texts[id];
			delete over[id];
			kept = kept.filter((other) => other !== id);
		}
		if (line && Object.keys(taken.edits).length > 0) stash[line] = taken;
	}

	$effect.pre(() => {
		const to = lineKey;
		if (!restored) return;
		untrack(() => {
			const from = typedFor;
			typedFor = to;
			if (from === undefined || from === to) return;
			shelve(from);
			const back = stash[to];
			if (back === undefined) return;
			Object.assign(edits, back.edits);
			Object.assign(texts, back.texts);
			Object.assign(over, back.over);
			delete stash[to];
		});
	});

	const addLabel = $derived(noun && spot !== null ? words.addLine(noun.one, spot) : words.add);
	const doneLabel = $derived(noun && spot !== null ? words.fixLine(noun.one, spot) : common.done);
	const removeLabel = $derived(source === undefined ? common.delete : words.removeLine);
	const finishedLabel = $derived(
		scopeField === undefined ? common.done : words.finished(scopeField.name)
	);

	function close(): void {
		if (onclose) onclose();
		else if (rowsHref !== undefined) void goto(rowsHref);
	}

	// On a phone the bottom bar holds this form's button.
	$effect(() => {
		if (onclose !== undefined) return;
		const name = next?.name;
		if (edited) {
			shell.form = {
				ready: true,
				hint: '',
				label: doneLabel,
				add: leave,
				remove: removeRow,
				removeLabel
			};
		} else if (name !== undefined) {
			shell.form = {
				ready: !settling,
				hint: '',
				label: name,
				onward: true,
				add: onward
			};
		} else if (finished) {
			shell.form = { ready: !settling, hint: '', label: finishedLabel, add: close };
		} else {
			shell.form = {
				ready: ready && !settling,
				hint: asked && !ready ? why : '',
				label: addLabel,
				add: commit,
				hidden: unscopedYet
			};
		}
		return () => {
			shell.form = null;
		};
	});

	function leave(): void {
		finish();
		settle();
	}

	function onward(): void {
		if (next === undefined || settling) return;
		pickOption(next.name);
		settle();
	}

	function onLine(number: number): void {
		finish();
		touch();
		at = number;
	}

	/** What the button at the foot of the form does. */
	async function act(): Promise<void> {
		if (edited) return leave();
		const was = settling;
		if (next !== undefined) onward();
		else if (finished) close();
		else commit();
		if (was || !settling || !wideScreen.current) return;
		await tick();
		form?.querySelector<HTMLElement>(BOXES)?.focus();
	}

	function commit(): void {
		if (settling) return;
		if (!ready) {
			asked = true;
			refused('add', invalid.length > 0 ? 'unreadable' : 'incomplete');
			for (const field of invalid) left[field.id] = true;
			return;
		}
		asked = false;
		const made = pending === '' ? undefined : linkedRow(pending);
		const row: Record<string, Value> = {};
		const put = (id: string, value: Value): void => {
			if (!blank(value)) row[id] = value;
		};
		for (const field of keys) put(field.id, keyValue(field));
		if (made !== undefined && sourceField !== undefined) put(sourceField.id, made.id);
		for (const [id, value] of Object.entries(filled)) put(id, value);
		for (const field of others) put(field.id, shown(field));
		for (const field of all.filter((field) => daily.has(field.id) && !fields.includes(field))) {
			put(field.id, carried(field));
		}
		if (counter !== undefined) put(counter.id, count);
		const under =
			counter !== undefined ? undefined : source !== undefined ? spot : line?.planned?.id;

		if (dateField !== undefined) {
			put(
				dateField.id,
				edits[dateField.id] ?? filled[dateField.id] ?? stamp(dateField, todayIso())
			);
		}
		Object.assign(row, hiddenDay(dayOfRows, row, fields, app.lockedFields(tableId)));

		const taken = others.filter((field) => PICKS.has(field.type) && field.id in edits);
		if (taken.length > 0) {
			picks = {
				day: formDay,
				values: {
					...(picks.day === formDay ? picks.values : {}),
					...Object.fromEntries(taken.map((field) => [field.id, edits[field.id] ?? null]))
				}
			};
		}
		const { changes, ids } = insertRows(app.ws, tableId, [row]);
		const group = app.apply(
			[...(made?.changes ?? []), ...choiceChanges(app.ws, row), ...changes],
			tableWords.rowAdded
		);
		addedRow('form', ids[0], group?.id);
		// The table beside scrolls to the row and lights it.
		if (onclose) lightUp([ids[0]], 'written');
		if (under) {
			placed[ids[0]] = String(under);
			writeDraft(`line.${view.id}`, Object.fromEntries(Object.entries(placed).slice(-KEPT_LINES)));
		}
		buzz();
		if (picking !== null && row[picking.field.id] === picking.found.title) {
			void fillRow(group, tableWords.rowAdded, ids[0], picking.field, picking.found);
		}
		picking = null;

		added =
			sets || nameless
				? Object.fromEntries(keys.map((field) => [field.id, row[field.id] ?? null]))
				: {};
		const date = dateField === undefined ? undefined : edits[dateField.id];
		// A day picked by hand stays for the next set of that session.
		edits = sets && dateField !== undefined && date !== undefined ? { [dateField.id]: date } : {};
		texts = {};
		filled = {};
		pickWrote = {};
		offers = {};
		fresh = '';
		left = {};
		opened = [];
		kept = [];
		over = {};
		if (chosen !== FREE) chosen = null;
		at = null;

		flashed = ids[0] ?? null;
		clearTimeout(fading);
		fading = setTimeout(() => (flashed = null), 2000);
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		typedOver = new WeakMap();
		settle();
	}

	function onkeydown(event: KeyboardEvent): void {
		const box = event.target;
		const letter = event.key.toLowerCase();
		// Nothing typed there to take back: the keys are the app's, as outside a box.
		if (
			(event.metaKey || event.ctrlKey) &&
			(letter === 'z' || letter === 'y') &&
			isBox(box) &&
			(typedOver.get(box) ?? box.value) === box.value
		) {
			event.preventDefault();
			if (letter === 'y' || event.shiftKey) redoChange();
			else undoChange();
			return;
		}
		if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
		// A held Enter would click again and again; a stepper's is meant to.
		if (event.repeat && box instanceof HTMLButtonElement && !('repeats' in box.dataset)) {
			event.preventDefault();
			return;
		}
		// EntryKey's new choice has a form of its own to submit.
		if (!(box instanceof HTMLInputElement) || box.closest('form') !== null) return;
		event.preventDefault();
		if (box.enterKeyHint === 'next') {
			const boxes = [...(form?.querySelectorAll<HTMLElement>(BOXES) ?? [])];
			boxes[boxes.indexOf(box) + 1]?.focus();
		} else if (!event.repeat) {
			void act();
		}
	}

	function pickKey(field: FieldDef, value: Value): void {
		if (edited) {
			write({ [field.id]: value });
			return;
		}
		touch();
		const before = keyValue(field);
		if (sets && !blank(before) && !sameValue(before, value)) dropNumbers();
		edits[field.id] = value;
		showAll = false;
		at = null;
		if (field.id !== grouping?.id) return;
		chosen = null;
		added = {};
		picks = { day: '', values: {} };
		kept = [];
		for (const item of items) delete edits[item.id];
	}

	/** The row a linked table lacks for `name`, for the row logged under it. */
	function linkedRow(name: string): { changes: Change[]; id: string } | undefined {
		const target = sourceField?.target;
		const primary = target && app.ws.primaryField(target);
		if (!target || !primary) return undefined;
		const made: Record<string, Value> = { [primary.id]: name };
		// Made where the options come from, the row has to be offered there again.
		const where = source?.table === target ? source.where : undefined;
		const under = where && app.ws.field(where.field);
		if (under && scope !== '') made[under.id] = valueFor(app.ws, under, scope);
		const { changes, ids } = insertRows(app.ws, target, [made]);
		return { changes: [...choiceChanges(app.ws, made), ...changes], id: ids[0] };
	}

	function pickOption(name: string): void {
		if (sourceField === undefined) return;
		finish();
		asked = false;
		const value = valueFor(app.ws, sourceField, name);
		pickKey(sourceField, value);
		fresh = value === null ? name : '';
	}

	function pickScope(name: string): void {
		if (scopeField === undefined || sourceField === undefined) return;
		finish();
		const value = valueFor(app.ws, scopeField, name);
		touch();
		picks = {
			day: formDay,
			values: { ...(picks.day === formDay ? picks.values : {}), [scopeField.id]: value }
		};
		delete edits[scopeField.id];
		delete edits[sourceField.id];
		fresh = '';
		added = {};
		at = null;
		dropNumbers();
	}

	// Numbers typed for one key are not another's; where there are lines, each keeps its own.
	function dropNumbers(): void {
		if (lined()) return;
		for (const other of others.filter((other) => STEPPED.has(other.type))) {
			delete edits[other.id];
			delete texts[other.id];
			delete over[other.id];
			kept = kept.filter((id) => id !== other.id);
		}
	}

	/** Where the form's own field lists nothing to pick from, what the source's rows say there. */
	function theirsIn(source: ChoiceSource, field: FieldDef): string[] {
		const where = source.where && app.ws.field(source.where.field);
		const rows = where === undefined ? [] : app.ws.rows(source.table);
		return [
			...rows.map((row) => nameOf(app.ws, where!, row.data[where!.id])),
			...mostUsed(ordered, field)
		];
	}

	const scopeChoices = $derived.by(() => {
		void app.version;
		if (source === undefined || scopeField === undefined) return [];
		const names =
			scopeField.type === 'link' && scopeField.target !== null
				? app.ws.rows(scopeField.target).map((row) => app.ws.rowTitle(row.id))
				: scopeField.choices.length > 0
					? scopeField.choices.map((choice) => choice.name)
					: theirsIn(source, scopeField);
		const offering = names.filter((name) => sourceOptions(app.ws, source, name).length > 0);
		const listed: string[] = [];
		for (const name of offering.length > 0 ? offering : names) {
			if (name !== '' && !listed.some((other) => sameName(other, name))) listed.push(name);
		}
		return listed.map((name) => {
			const last = ordered.find(
				(row) => done(row) && sameName(nameOf(app.ws, scopeField, row.data[scopeField.id]), name)
			);
			return { name, last: last === undefined ? '' : listedDay(dayOf(last)) };
		});
	});

	const unscopedYet = $derived(scopeField !== undefined && scope === '' && scopeChoices.length > 0);

	// The days that hold the picked session.
	const marks = $derived(
		new Set(
			ordered
				.filter(
					(row) =>
						scopeField === undefined ||
						sameName(nameOf(app.ws, scopeField, row.data[scopeField.id]), scope)
				)
				.map(dayOf)
		)
	);

	function pickOnCalendar(day: string): void {
		if (dateField === undefined) return;
		finish();
		at = null;
		pickDay(dayPicked(dateField, edits[dateField.id] ?? stamp(dateField), day));
	}

	const otherNames = $derived.by((): string[] => {
		void app.version;
		if (source === undefined || sourceField === undefined) return [];
		const named = app.ws.field(source.name);
		const own =
			sourceField.type === 'link' && sourceField.target !== null
				? app.ws.rows(sourceField.target).map((row) => app.ws.rowTitle(row.id))
				: sourceField.type === 'choice'
					? sourceField.choices.map((choice) => choice.name)
					: mostUsed(ordered, sourceField);
		const theirs =
			named === undefined
				? []
				: app.ws.rows(source.table).map((row) => nameOf(app.ws, named, row.data[named.id]));
		const found: string[] = [];
		for (const name of [...own, ...theirs]) {
			if (name !== '' && !found.some((other) => sameName(other, name))) found.push(name);
		}
		return found;
	});

	function choose(next: PlanLine): void {
		const row = next.logged ?? next.planned;
		if (!adds) {
			if (row !== null) open(row);
		} else if (next.logged !== null) {
			void revise(next.logged);
		} else if (next.planned !== null) {
			finish();
			touch();
			chosen = next.planned.id;
			for (const item of items) delete edits[item.id];
		}
	}

	function another(): void {
		finish();
		kept = [];
		added = Object.fromEntries(items.map((field) => [field.id, keyValue(field)]));
		chosen = FREE;
	}

	function open(row: Rec): void {
		rowId = row.id;
		rowOpen = true;
	}

	function openFields(): void {
		const row = edited;
		if (!row) return;
		finish();
		open(row);
	}

	/** Stands the boxes on a logged row; a second tap leaves it. */
	async function revise(row: Rec): Promise<void> {
		const again = editing === row.id;
		finish();
		if (again) return;
		editFrom = { ...row.data };
		pickWrote = {};
		editing = row.id;
		at = null;
		offers = {};
		await tick();
		form?.scrollIntoView({ block: 'nearest' });
	}

	function write(values: Record<string, Value>): void {
		if (!edited) return;
		const changes = [...choiceChanges(app.ws, values), ...updateRow(app.ws, edited.id, values)];
		if (editGroup !== null && app.amend(editGroup, changes)) return;
		editGroup = app.apply(changes, tableWords.rowChanged)?.id ?? null;
	}

	function finish(): void {
		const row = edited;
		const bad = row && others.find(unreadable);
		const emptied = others.filter(
			(field) =>
				row !== undefined &&
				field.id in editTexts &&
				readValue(field, editTexts[field.id]) === null &&
				!blank(row.data[field.id])
		);
		if (emptied.length > 0) write(Object.fromEntries(emptied.map((field) => [field.id, null])));
		if (bad) showToast(invalidText(bad, editTexts[bad.id]));
		else if (editGroup !== null) showToast(tableWords.rowChanged, editGroup);
		editGroup = null;
		editing = null;
		editTexts = {};
		typedOver = new WeakMap();
	}

	function removeRow(): void {
		const row = edited;
		if (!row) return;
		editGroup = null;
		editTexts = {};
		finish();
		at = null;
		// Longer than a double tap: « Add » has taken this button's place.
		settle(2 * DOUBLE_TAP);
		dropRow(row);
	}

	function swipeRow(row: Rec): void {
		if (row.id === edited?.id) removeRow();
		else dropRow(row);
	}

	function dropRow(row: Rec): void {
		// Where the rows have lines, each keeps its own number; elsewhere the ones after it close the gap.
		const after = counter === undefined || lined() ? [] : following(row, counter.id);
		applyWithUndo(
			[
				...deleteRecords(app.ws, [row.id]),
				...after.flatMap((other) =>
					updateRow(app.ws, other.id, { [counter!.id]: Number(other.data[counter!.id]) - 1 })
				)
			],
			tableWords.rowDeleted
		);
	}

	function following(row: Rec, number: string): Rec[] {
		const from = row.data[number];
		if (typeof from !== 'number') return [];
		return ordered.filter(
			(other) =>
				dayOf(other) === dayOf(row) &&
				items.every((field) => sameValue(other.data[field.id], row.data[field.id])) &&
				Number(other.data[number]) > from
		);
	}

	/** Within the picked session where it has rows: its exercises, not every one. */
	function usedOf(field: FieldDef): string[] {
		const within =
			grouping === undefined || field.id === grouping.id || blank(groupValue)
				? []
				: ordered.filter((row) => sameValue(row.data[grouping.id], groupValue));
		const held = within.length > 0 ? within : ordered;
		// What was only planned comes after what was done.
		return [...new Set([...mostUsed(held.filter(done), field), ...mostUsed(held, field)])];
	}

	function listedDay(day: string): string {
		return day === today ? words.todayShort : formatDate(day);
	}

	function dayName(day: string): string {
		return day === today ? words.today : formatDate(day);
	}

	const total = $derived.by(() => {
		void app.version;
		const charts = app.ws
			.views(tableId)
			.filter((other) => other.type === 'chart')
			.map((other) => {
				const setup = chartSetup(all, other.config, logged);
				return { setup: { ...setup, filters: other.config.filters }, goal: setup.goal };
			})
			.filter(({ setup }) => {
				const x = all.find((field) => field.id === setup.x);
				return setup.bucket === 'day' && setup.agg === 'sum' && x !== undefined && isDated(x.type);
			});
		const chart = charts.find((other) => other.goal !== undefined) ?? charts[0];
		const y = all.find((field) => field.id === chart?.setup.y);
		if (chart === undefined || y === undefined) return null;
		const points = app.chart(tableId, chart.setup)?.points ?? [];
		const sum = points
			.filter((point) => point.x === today)
			.reduce((add, point) => add + point.y, 0);
		return { y, sum: Math.round(sum * 1000) / 1000, goal: chart.goal };
	});

	function amount(field: FieldDef, value: number): string {
		return field.type === 'number' && !field.unit ? formatNumber(value) : formatValue(field, value);
	}

	const filters = $derived(
		plan === null && !showAll ? picked.filter(({ field }) => items.includes(field)) : []
	);

	const history = $derived(
		ordered.filter((row) =>
			filters.every(({ field, value }) => sameValue(row.data[field.id], value))
		)
	);

	const lead = $derived(
		title ?? keys[0] ?? others.find((field) => field.type === 'text' || field.type === 'choice')
	);

	const columns = $derived.by(() => {
		const usable = (field: FieldDef): boolean =>
			field.id !== lead?.id &&
			field.id !== readDay?.id &&
			!['image', 'longtext', 'formula', 'url'].includes(field.type);
		if (spread) return all.filter(usable).slice(0, 6);
		// The set's number is told by the order of the rows, and would take a measure's column.
		const numbers = others.filter(
			(field) =>
				usable(field) &&
				field.id !== counter?.id &&
				(isNumeric(field.type) || field.type === 'rating')
		);
		const rating = numbers.find((field) => field.type === 'rating');
		const amounts = numbers.filter((field) => field.type !== 'rating');
		return (rating === undefined ? amounts.slice(0, 2) : [rating, ...amounts.slice(0, 1)]).sort(
			(a, b) => others.indexOf(a) - others.indexOf(b)
		);
	});

	const wordy = (field: FieldDef): boolean => !isNumeric(field.type) && field.type !== 'rating';

	// Beside the form there is room to share: numbers grow with it, long values wrap.
	const listed = $derived(
		[
			'4.5rem',
			...(lead === undefined ? [] : ['minmax(0, 1.5fr)']),
			...columns.map((field) =>
				wordy(field) || lead === undefined
					? 'minmax(0, 1fr)'
					: spread
						? 'minmax(4.5rem, 1fr)'
						: '4.5rem'
			)
		].join(' ')
	);

	// The history's columns: the day, the field that names a row, then the others.
	const dated = $derived<(FieldDef | null)[]>([
		null,
		...(lead === undefined ? [] : [lead]),
		...columns
	]);
	const numbered = (at: number): boolean =>
		at > (lead === undefined ? 0 : 1) && !wordy(dated[at] as FieldDef);

	// The desktop plan sets last time and today side by side, one column each per number.
	const wide = $derived(
		others.filter((field) => isNumeric(field.type)).filter((field) => fields.includes(field))
	);
	const lines = $derived(plan?.groups.flatMap((group) => group.lines) ?? []);

	function summary(row: Rec | null): string {
		if (row === null) return '';
		return measured
			.filter((field) => !blank(row.data[field.id]))
			.map((field) => formatValue(field, row.data[field.id]))
			.join(' × ');
	}

	// Beside the table there is no room to lay the history out.
	const spread = $derived(onclose === undefined && roomy.current);

	function revealLine(node: HTMLElement, on: boolean): { update(on: boolean): void } {
		const show = (now: boolean): void => {
			// Only where the plan scrolls on its own: on a phone this would pull the page off the form.
			if (now && spread) node.scrollIntoView({ block: 'nearest' });
		};
		show(on);
		return { update: show };
	}

	const planned = $derived(
		(spread
			? ['var(--spacing-control)', ...wide.map(() => '1fr'), ...wide.map(() => '1fr')]
			: ['4.5rem', '1fr', '1fr']
		).join(' ')
	);
</script>

{#snippet label(field: FieldDef, aside: string = '')}
	<span class="flex min-w-0 items-baseline justify-between gap-2 text-sm">
		<label for="entry-{field.id}" class="truncate text-ink-3">{field.name}</label>
		{#if aside !== ''}<span class="shrink-0 font-semibold text-ink">{aside}</span>{/if}
	</span>
{/snippet}

{#snippet problem(field: FieldDef)}
	{#if unreadable(field) && (left[field.id] || STEPPED.has(field.type))}
		<p class="flex items-center gap-2 text-sm text-ink-3" role="alert">
			<Icon name="warn" class="size-4 shrink-0 text-warn" />
			{field.type === 'email' || field.type === 'phone' || field.type === 'url'
				? gridWords.invalid[field.type](typed[field.id])
				: field.type === 'duration'
					? gridWords.invalid.duration(typed[field.id])
					: gridWords.invalid.number(typed[field.id])}
		</p>
	{/if}
{/snippet}

{#snippet key(field: FieldDef)}
	<EntryKey
		{field}
		value={keyValue(field)}
		used={usedOf(field)}
		keeps={sets}
		onpick={(next) => pickKey(field, next)}
	/>
{/snippet}

{#snippet waiting(field: FieldDef, named: string)}
	{@const offer = offerOf(view.id, field.id)}
	{#if offer !== null && offer.text !== textOf(field)}
		<TypedOffer
			label={named}
			text={offer.text}
			onreplace={() => takeOffer(field)}
			ondismiss={() => dropOffer(view.id, field.id)}
		/>
	{/if}
{/snippet}

{#snippet control(field: FieldDef)}
	{@const value = shown(field)}
	<div class="flex min-w-0 flex-col gap-1" data-enters>
		{#if keyIds.has(field.id)}
			{@render key(field)}
		{:else if STEPPED.has(field.type)}
			{@render label(field)}
			<Stepper
				id="entry-{field.id}"
				label={field.name}
				text={textOf(field)}
				placeholder={boxed(field, hint(field))}
				unit={field.type === 'currency' || field.type === 'percent' || field.unit
					? formatValue(field, 0).replace(/[\d\s., ]/gu, '')
					: undefined}
				inputmode={field.type === 'duration' ? 'text' : 'decimal'}
				enterkeyhint={boxAfter(field) ? 'next' : 'done'}
				invalid={unreadable(field)}
				oninput={(text) => type(field, text)}
				onstep={(direction) => step(field, direction)}
			/>
		{:else if field.type === 'rating'}
			{@const scale = ratingScale(field)}
			{@render label(field, typeof value === 'number' ? formatValue(field, value) : '')}
			<Rating
				{...scale}
				id="entry-{field.id}"
				label={field.name}
				value={typeof value === 'number' ? value : null}
				onchange={(next) => set(field, next)}
			/>
		{:else if field.type === 'text'}
			{@render label(field)}
			<Suggest
				id="entry-{field.id}"
				{field}
				label={field.name}
				text={textOf(field)}
				sources={sourcesOf(field)}
				enterkeyhint="next"
				oninput={(text) => type(field, text)}
				onpick={(option) => suggested(field, option)}
			/>
			{#if field.id === title?.id && unseen.length > 0}
				<div class="flex flex-col text-sm text-ink-3" data-testid="entry-filled">
					{#each unseen as other (other.id)}
						<span class="truncate"><CellValue field={other} value={filled[other.id]} /></span>
					{/each}
				</div>
			{/if}
			{#if field.id === title?.id}
				{#each loose as id (id)}
					<Offers
						{id}
						label
						names={offers[id]}
						value={valueOf(id)}
						onpick={(next) => take(id, next)}
					/>
				{/each}
			{/if}
		{:else if field.type === 'choice'}
			<EntryKey {field} {value} used={usedOf(field)} onpick={(next) => set(field, next)} />
		{:else if field.type === 'url' || field.type === 'email' || field.type === 'phone'}
			{@render label(field)}
			<Input
				id="entry-{field.id}"
				type={field.type === 'phone' ? 'tel' : field.type}
				autocomplete="off"
				enterkeyhint="done"
				aria-invalid={unreadable(field) || undefined}
				value={textOf(field)}
				oninput={(event) => type(field, event.currentTarget.value)}
				onblur={() => (left[field.id] = true)}
			/>
		{:else}
			{@render label(field)}
			<FieldInput
				id="entry-{field.id}"
				{field}
				used={field.type === 'choices' ? usedOf(field) : undefined}
				bind:value={() => shown(field), (next) => set(field, next ?? null)}
			/>
		{/if}
		{#if offers[field.id] !== undefined && inputs.includes(field)}
			<Offers
				id={field.id}
				names={offers[field.id]}
				value={shown(field)}
				onpick={(next) => set(field, next)}
			/>
		{/if}
		{@render problem(field)}
		{@render waiting(field, '')}
	</div>
{/snippet}

<!-- A choice reads as a title here, not as a tag. -->
{#snippet named(field: FieldDef, value: Value | undefined)}
	{#if field.type === 'choice'}
		<span class="truncate">{value}</span>
	{:else}
		<CellValue {field} {value} />
	{/if}
{/snippet}

{#snippet boxes()}
	{#each rows as pair (pair[0].id)}
		{#if pair.length === 2}
			<div class="grid grid-cols-2 gap-2">
				{@render control(pair[0])}
				{@render control(pair[1])}
			</div>
		{:else}
			{@render control(pair[0])}
		{/if}
	{/each}

	{#if pictures.length + notes.length + checks.length + choicesCarried.length + folded.size > 0 || (dateField !== undefined && source === undefined)}
		<div class="flex flex-wrap items-start gap-1.5" data-enters>
			{#each pictures as field (field.id)}
				<ImageInput
					{field}
					asChip
					bind:value={() => shown(field), (next) => set(field, next ?? null)}
				/>
			{/each}
			{#each notes as field (field.id)}
				{@const on = opened.includes(field.id) || !blank(shown(field))}
				<button
					type="button"
					class="{chip} {on ? chipOn : chipOff}"
					aria-expanded={on}
					onclick={() => {
						if (blank(shown(field))) {
							opened = on ? opened.filter((id) => id !== field.id) : [...opened, field.id];
						}
					}}
				>
					{field.name}
				</button>
			{/each}
			{#each checks as field (field.id)}
				{@const on = shown(field) === true}
				<button
					type="button"
					class="{chip} {on ? chipOn : chipOff}"
					aria-pressed={on}
					onclick={() => set(field, !on)}
				>
					{field.name}
				</button>
			{/each}
			{#each choicesCarried.filter((field) => field.type === 'choice') as field (field.id)}
				{@const value = shown(field)}
				<Menu label={field.name}>
					{#snippet trigger(props)}
						<button {...props} type="button" class="{chip} {chipOff}">
							{#if !blank(value)}
								<span
									class="size-mark rounded-box"
									style={swatch(
										field.choices.find((choice) => choice.name === value)?.color ?? null
									)}
								></span>
							{/if}
							{blank(value) ? field.name : value}
						</button>
					{/snippet}
					{#each field.choices as choice (choice.name)}
						<MenuItem onSelect={() => set(field, choice.name)}>{choice.name}</MenuItem>
					{/each}
					{#if !blank(value)}
						<MenuItem icon="x" onSelect={() => set(field, null)}>{common.clear}</MenuItem>
					{/if}
				</Menu>
			{/each}
			{#if folded.size > 0}
				<button
					type="button"
					class="{chip} {unfolded ? chipOn : chipOff}"
					aria-expanded={unfolded}
					onclick={() => (unfolded = !unfolded)}
				>
					{common.more}
				</button>
			{/if}
			{#if dateField !== undefined && source === undefined}
				{@const day = dateField}
				<DateInput
					id="entry-{day.id}"
					field={day}
					label={day.name}
					asChip
					bind:value={
						() =>
							edited
								? (edited.data[day.id] ?? null)
								: (edits[day.id] ?? filled[day.id] ?? stamp(day)),
						(next) => pickDay(next ?? null)
					}
				/>
			{/if}
		</div>
	{/if}

	{#each unscoped.filter((field) => !inputs.includes(field)) as field (field.id)}
		{@render waiting(field, field.name)}
	{/each}

	{#each notes as field (field.id)}
		{#if opened.includes(field.id) || !blank(shown(field))}
			<!-- svelte-ignore a11y_autofocus -->
			<Textarea
				aria-label={field.name}
				placeholder={field.name}
				autofocus={blank(shown(field))}
				value={textOf(field)}
				oninput={(event) => type(field, event.currentTarget.value)}
			/>
		{/if}
	{/each}
{/snippet}

{#snippet actions()}
	{#if edited}
		<div class="flex justify-end gap-2">
			<Button variant="ghost" class={docked ? 'max-sm:hidden' : ''} onclick={removeRow}>
				{removeLabel}
			</Button>
			<Button variant="ghost" onclick={openFields}>{words.allFields}</Button>
			<Button variant="primary" class={docked ? 'max-sm:hidden' : ''} onclick={leave}>
				{doneLabel}
			</Button>
		</div>
	{:else if next !== undefined}
		<Button
			variant="primary"
			class="min-w-0 shrink-0 self-end {docked ? 'max-sm:hidden' : ''}"
			aria-disabled={settling}
			onclick={onward}
		>
			<span class="truncate">{next.name}</span>
			<Icon name="chevron" class="size-4" />
		</Button>
	{:else if finished}
		<Button
			variant="primary"
			class="min-w-0 shrink-0 self-end {docked ? 'max-sm:hidden' : ''}"
			aria-disabled={settling}
			onclick={() => !settling && close()}
		>
			<span class="truncate">{finishedLabel}</span>
		</Button>
	{:else}
		<Tooltip text={why || undefined} side="top">
			{#snippet children(props)}
				<Button
					{...props}
					variant="primary"
					class="min-w-0 shrink-0 self-end {docked ? 'max-sm:hidden' : ''}"
					aria-disabled={!ready || settling}
					onclick={commit}
				>
					<span class="truncate" aria-live="polite">
						{asked && !ready ? why : addLabel}
					</span>
				</Button>
			{/snippet}
		</Tooltip>
	{/if}
{/snippet}

{#snippet numbers(row: Rec | null)}
	{#each wide as field (field.id)}
		<span class="truncate px-2 text-right">
			{#if row !== null}<CellValue {field} value={row.data[field.id]} />{/if}
		</span>
	{/each}
{/snippet}

{#snippet valued(field: FieldDef, row: Rec)}
	{#if field.type === 'rating'}
		{blank(row.data[field.id]) ? '' : formatValue(field, row.data[field.id])}
	{:else}
		<CellValue {field} value={row.data[field.id]} wrap={spread} />
	{/if}
{/snippet}

{#if fields.length === 0}
	<Empty text={words.noEntryFields} />
{:else}
	<div
		class="flex min-h-full flex-col {onclose
			? ''
			: `lg:grid lg:h-full lg:min-h-0 ${adds ? 'lg:grid-cols-[var(--spacing-entry)_minmax(0,1fr)]' : 'lg:grid-cols-1'}`}"
	>
		{#if adds}
			<div
				class="flex shrink-0 flex-col {onclose
					? ''
					: 'lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-rule'}"
			>
				{#if onclose && source === undefined}
					<div class="flex items-center gap-2 border-b border-rule py-1.5 pr-2 pl-4">
						<h2 class="min-w-0 flex-1 truncate text-title font-semibold tight">{words.newRow}</h2>
						<IconButton icon="x" label={common.close} onclick={onclose} />
					</div>
				{/if}
				{#if total !== null}
					<div class="border-b border-rule px-4 py-2.5" data-testid="entry-total">
						<p class="flex items-baseline justify-between gap-2 text-ink-3">
							<span>{words.today}</span>
							<span class="truncate">
								<b class="text-title font-semibold tight text-ink">{amount(total.y, total.sum)}</b>
								{#if total.goal !== undefined}/ {amount(total.y, total.goal)}{/if}
								{#if total.y.type === 'number' && !total.y.unit}{total.y.name}{/if}
							</span>
						</p>
						{#if total.goal !== undefined && total.goal > 0}
							<div class="mt-1.5 h-1 bg-tint-2" aria-hidden="true">
								<div
									class="h-full bg-accent"
									style="width: {Math.min(100, (total.sum / total.goal) * 100)}%"
								></div>
							</div>
						{/if}
					</div>
				{/if}

				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div
					bind:this={form}
					class="flex flex-col gap-3 px-4 pt-3.5 pb-4"
					role="group"
					aria-label={words.newRow}
					{onkeydown}
					{onbeforeinput}
				>
					{#if source !== undefined && sourceField !== undefined}
						<EntryOptions
							scope={scopeField === undefined || (scope === '' && !unscopedYet)
								? undefined
								: {
										name: scopeField.name,
										value: scope,
										choices: scopeChoices,
										onpick: pickScope
									}}
							day={dayName(formDay)}
							calendar={dateField === undefined
								? undefined
								: { value: formDay, marks, onpick: pickOnCalendar }}
							{onclose}
							rowsHref={wideScreen.current ? undefined : rowsHref}
							rowsCount={logged.length}
							other={{ name: sourceField.name, names: otherNames, onpick: pickOption }}
							{options}
							openName={openedOption?.name ?? null}
							{noun}
							{note}
							lastDay={before.day === '' ? '' : formatDate(before.day)}
							nowDay={dayName(formDay)}
							lines={Array.from({ length: lineCount }, (_, index) => ({
								number: index + 1,
								last: summary(before.lines[index] ?? null),
								now: summary(todays[index] ?? null),
								row: todays[index]
							}))}
							current={spot}
							loose={edited !== undefined && spot === null}
							{flashed}
							onopen={pickOption}
							online={onLine}
							onrow={revise}
							panel={boxes}
							{actions}
						/>
					{:else}
						{#if !headed}
							{#if grouping !== undefined}
								{@render key(grouping)}
							{/if}

							{#if heading !== undefined}
								<div class="flex items-baseline justify-between gap-2">
									<h3 class="flex min-w-0 gap-2 truncate font-semibold">
										{#each items as field (field.id)}
											{@render named(field, heading.data[field.id])}
										{/each}
									</h3>
									{#if counter !== undefined}
										<span class="shrink-0 text-ink-3">
											{counter.name}
											{edited ? edited.data[counter.id] : count}
										</span>
									{/if}
								</div>
							{:else}
								{#each items as field (field.id)}
									{@render key(field)}
								{/each}
								{#if counter !== undefined && picked.length === keys.length}
									<p class="text-ink-3">{counter.name} {count}</p>
								{/if}
							{/if}
						{/if}

						{#if !edited && (sets || (measured.length > 1 && keys.length > 0 && picked.length === keys.length)) && reference !== undefined && summary(reference) !== ''}
							<p class="text-sm text-ink-3">
								<button
									type="button"
									class="min-w-0 rounded-box text-left transition-colors motion hover:underline {touchArea} {focus}"
									onclick={() => reference && open(reference)}
								>
									{words.ofDay(dayName(dayOf(reference)))}
									<b class="font-semibold text-ink">{summary(reference)}</b>
								</button>
							</p>
						{/if}

						{@render boxes()}
						{@render actions()}
					{/if}
				</div>
			</div>
		{/if}

		<div
			class="flex min-w-0 flex-col border-t border-rule {onclose
				? plan === null
					? 'hidden'
					: ''
				: `lg:min-h-0 lg:overflow-auto lg:border-t-0 ${source !== undefined && adds ? 'max-lg:hidden' : ''}`}"
			role="group"
			aria-label={words.lastTime}
		>
			{#if rowsHref !== undefined && !wideScreen.current}
				<Row href={rowsHref} value={formatNumber(logged.length)}>{words.allRows}</Row>
			{/if}
			{#if plan !== null}
				<div class="grid shrink-0 text-ink-3" style:grid-template-columns={planned}>
					<div class="sticky top-0 z-10 col-span-full grid grid-cols-subgrid bg-raised">
						{#if spread}
							<span></span>
							<span
								class="flex h-row items-center border-b border-rule px-2 text-sm font-medium text-ink-3"
								style="grid-column: span {wide.length}"
							>
								{formatDate(plan.day)}
							</span>
							<span
								class="flex h-row items-center border-b border-l border-rule px-2 text-sm font-medium text-ink"
								style="grid-column: span {wide.length}"
							>
								{dayName(formDay)}
							</span>
							<span class="border-b border-rule"></span>
							{#each [...wide, ...wide] as field, at (`${field.id}-${at}`)}
								<span
									class="flex h-row items-center justify-end truncate border-b border-rule px-2 text-sm font-medium text-ink-3 {at ===
									wide.length
										? 'border-l'
										: ''}"
								>
									{field.name}
								</span>
							{/each}
						{:else}
							<span
								class="flex h-row items-center truncate border-b border-rule bg-band px-4 text-sm font-medium text-ink-3"
							>
								{counter?.name ?? ''}
							</span>
							<span
								class="flex h-row items-center justify-end border-b border-rule bg-band px-2 text-sm font-medium text-ink-3"
							>
								{formatDate(plan.day)}
							</span>
							<span
								class="flex h-row items-center justify-end border-b border-l border-rule bg-band px-4 text-sm font-medium text-ink"
							>
								{dayName(formDay)}
							</span>
						{/if}
					</div>
					{#each plan.groups as group (group.key)}
						<div
							class="col-span-full flex min-h-row items-center gap-2 border-b border-rule bg-band px-4 font-medium text-ink"
						>
							{#each items as field (field.id)}
								{@render named(field, group.row.data[field.id])}
							{/each}
						</div>
						{#each group.lines as item, at (item.planned?.id ?? item.logged?.id ?? at)}
							{@const on = edited ? item.logged?.id === edited.id : item === line}
							<button
								type="button"
								class="col-span-full grid min-h-row grid-cols-subgrid items-center border-b border-rule text-left transition-colors motion {focus} {on ||
								(item.logged !== null && item.logged.id === flashed)
									? 'bg-selected text-ink mark-selected'
									: item.logged !== null
										? 'text-ink hover:bg-tint'
										: 'hover:bg-tint'}"
								aria-pressed={on}
								use:revealLine={on}
								{@attach swiped(adds && item.logged ? () => swipeRow(item.logged!) : undefined)}
								onclick={() => choose(item)}
							>
								{#if spread}
									<span class="flex justify-center text-ink-3">
										{#if item.logged !== null}<Icon name="check" label={words.logged} />{/if}
									</span>
									{@render numbers(item.planned)}
									<span class="contents">{@render numbers(item.logged)}</span>
								{:else}
									<span class="px-4 text-ink-3 tabular-nums">
										{#if item.logged !== null}<span class="sr-only">{words.logged}</span>{/if}
										{counter === undefined
											? at + 1
											: ((item.logged ?? item.planned)?.data[counter.id] ?? at + 1)}
									</span>
									<span class="truncate px-2 text-right tabular-nums">
										{summary(item.planned)}
									</span>
									<span
										class="truncate border-l border-rule px-4 text-right text-ink tabular-nums"
										data-testid="entry-today"
									>
										{summary(item.logged)}
									</span>
								{/if}
							</button>
						{/each}
					{/each}
					{#if adds}
						<button
							type="button"
							class="col-span-full flex min-h-row items-center gap-2 px-4 text-left transition-colors motion hover:bg-tint {focus} {chosen ===
							FREE
								? 'bg-selected text-ink mark-selected'
								: ''}"
							aria-pressed={chosen === FREE}
							onclick={another}
						>
							<Icon name="plus" />{words.pickAnother(items.map((field) => field.name).join(', '))}
						</button>
					{/if}
				</div>
			{:else}
				{#if filters.length > 0}
					<p
						class="flex min-h-row shrink-0 items-center gap-2 border-b border-rule px-4"
						data-testid="entry-filter"
					>
						{#each filters as { field, value } (field.id)}
							<span class="text-sm text-ink-3">{field.name}</span>
							<CellValue {field} {value} />
						{/each}
						<button
							type="button"
							class="ml-auto shrink-0 rounded-box text-sm text-ink-3 underline decoration-edge underline-offset-2 transition-colors motion hover:text-ink pointer-coarse:self-stretch {focus}"
							onclick={() => (showAll = true)}
						>
							{gridWords.showAll}
						</button>
					</p>
				{/if}
				<Rows
					rows={history.slice(0, limit)}
					count={dated.length}
					id={(row) => row.id}
					template={listed}
					wrap={spread}
					lit={(row) => row.id === flashed || row.id === editing}
					onpick={adds ? revise : open}
					onswipe={adds ? swipeRow : undefined}
				>
					{#snippet head(at)}
						{@const field = at === 0 ? readDay : dated[at]}
						<span class="block {spread ? '' : 'truncate'} {numbered(at) ? 'text-right' : ''}">
							{field?.name ?? ''}
						</span>
					{/snippet}
					{#snippet cell(row, at, line)}
						{@const field = dated[at]}
						{#if field === null}
							<span class="text-ink-3">
								{line > 0 && dayOf(history[line - 1]) === dayOf(row) ? '' : listedDay(dayOf(row))}
							</span>
						{:else}
							<span
								class="block tabular-nums {spread ? '' : 'truncate'} {numbered(at)
									? 'text-right'
									: ''}"
							>
								{@render valued(field, row)}
							</span>
						{/if}
					{/snippet}
				</Rows>
				{#if history.length > limit}
					<button
						type="button"
						class="flex min-h-row shrink-0 items-center justify-center text-ink-3 transition-colors motion hover:bg-tint {focus}"
						onclick={() => (limit += PAGE)}
					>
						{words.showMore} ({formatNumber(history.length - limit)})
					</button>
				{/if}
			{/if}
		</div>
	</div>
	<RowSheet
		bind:open={rowOpen}
		{tableId}
		{rowId}
		order={plan === null ? history.slice(0, limit).map((row) => row.id) : undefined}
	/>
{/if}
