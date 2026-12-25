<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { dropDraft, readDraft, writeDraft } from '#lib/client/drafts.ts';
	import { addedRow, openedForm, refused } from '#lib/client/events.ts';
	import {
		editText,
		formatDate,
		formatNumber,
		formatValue,
		readValue
	} from '#lib/client/format.ts';
	import { fetchPicked, fillRow } from '#lib/client/lookup.svelte.ts';
	import { dropOffer, holdOffer, offerOf } from '#lib/client/offers.svelte.ts';
	import { choiceChanges, pickedValues } from '#lib/client/picked.ts';
	import { rowsView } from '#lib/client/directory.svelte.ts';
	import { rowsUrl } from '#lib/client/nav.ts';
	import { shell } from '#lib/client/shell.svelte.ts';
	import { showToast } from '#lib/client/toast.svelte.ts';
	import { currentDay } from '#lib/client/today.svelte.ts';
	import { chartSetup, defaultMatch, entryFields, insertRows } from '#lib/core/actions.ts';
	import { blank, entryPlan, nextLine, sameValue } from '#lib/core/entry.ts';
	import type { Plan, PlanLine } from '#lib/core/entry.ts';
	import {
		counterField,
		dayField,
		described,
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
	import type { Found } from '#lib/core/lookup.ts';
	import type { FieldDef, Rec, Value, ViewDef } from '#lib/core/model.ts';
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
	import { roomy, wide as wideScreen } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Rating from '#lib/ui/Rating.svelte';
	import Stepper from '#lib/ui/Stepper.svelte';
	import { chip, chipOff, chipOn, focus, input, touchArea } from '#lib/ui/styles.ts';
	import Textarea from '#lib/ui/Textarea.svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	import CellValue from './CellValue.svelte';
	import DateInput from './DateInput.svelte';
	import { durationStep } from './dates.ts';
	import EntryKey from './EntryKey.svelte';
	import FieldInput from './FieldInput.svelte';
	import ImageInput from './ImageInput.svelte';
	import Offers from './Offers.svelte';
	import RowSheet from './RowSheet.svelte';
	import Suggest from './Suggest.svelte';
	import type { Source, Suggestion } from './Suggest.svelte';
	import TypedOffer from './TypedOffer.svelte';

	let {
		tableId,
		view,
		docked = false
	}: {
		tableId: string;
		view: ViewDef;
		/** Its Add sits in the app's bottom bar on a phone. */
		docked?: boolean;
	} = $props();

	const PAGE = 20;
	const FREE = 'free';
	const BOXES = ':is(input,textarea)';
	const STEPPED = new Set(['number', 'currency', 'percent', 'duration']);
	const PICKS = new Set(['choice', 'choices', 'link']);
	// What a planned line does not hand on: it is about that day, not about the set.
	const NOT_CARRIED = new Set(['rating', 'date', 'datetime', 'longtext', 'image']);

	type Draft = {
		offers?: Record<string, string[]>;
		edits: Record<string, Value>;
		texts: Record<string, string>;
		filled: Record<string, Value>;
		opened: string[];
		chosen: string | null;
		/** What a plan showed in each field before it was typed over. */
		over?: Record<string, Value>;
		picks?: Picks;
	};

	/** The choices picked by hand while logging a day's sets; null is one cleared. */
	type Picks = { day: string; values: Record<string, Value> };

	const all = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});
	const fields = $derived(entryFields(all, view.config));

	const logged = $derived.by(() => {
		void app.version;
		return app.ws.rows(tableId);
	});

	const keys = $derived(
		(view.config.match ?? defaultMatch(fields, logged))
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
			fields.find((field) => isDated(field.type) && !keyIds.has(field.id))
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
	const title = $derived(titleOf(others, logged));
	const measured = $derived(measures(others, logged, counter));
	const done = $derived(doneBy(others, ordered, counter));

	let edits = $state<Record<string, Value>>({});
	let texts = $state<Record<string, string>>({});
	let filled = $state<Record<string, Value>>({});
	let offers = $state<Record<string, string[]>>({});
	let opened = $state<string[]>([]);
	let chosen = $state<string | null>(null);
	// The keys of the row just added, for the next one: held while the screen lasts, never in a draft.
	let sticky = $state<Record<string, Value>>({});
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
	let form = $state<HTMLElement>();
	let over: Record<string, Value> = {};
	let picks = $state<Picks>({ day: '', values: {} });
	// The fields a page that died left typed, until they are typed in again.
	let kept = $state<string[]>([]);

	$effect(() => {
		if (restored || !app.ready) return;
		untrack(() => {
			const draft = readDraft<Draft>(`entry.${view.id}`);
			if (draft !== null) {
				({ edits, texts, filled, opened, chosen, offers = {} } = draft);
				over = draft.over ?? {};
				picks = draft.picks ?? picks;
				const typed = new Set([...Object.keys(edits), ...Object.keys(texts)]);
				kept = others.filter((field) => typed.has(field.id)).map((field) => field.id);
			}
			restored = true;
		});
	});

	$effect(() => {
		if (!restored) return;
		const typed =
			Object.keys(edits).length > 0 ||
			Object.keys(texts).length > 0 ||
			Object.keys(filled).length > 0 ||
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
				picks
			});
		else dropDraft(`entry.${view.id}`);
	});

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
				: (sticky[grouping.id] ?? latestGroup)
	);

	function planOf(value: Value): Plan | null {
		if (grouping === undefined || blank(value)) return null;
		return entryPlan(logged, { group: grouping, value, items, dayOf, today, done });
	}

	const plan = $derived(planOf(groupValue));

	const line = $derived.by((): PlanLine | undefined => {
		if (plan === null || chosen === FREE) return undefined;
		const open = plan.groups
			.flatMap((group) => group.lines)
			.find((candidate) => candidate.planned?.id === chosen && candidate.logged === null);
		return open ?? nextLine(plan);
	});

	// A log of sets: the keys are what is being done, and the numbers are what it measures.
	const sets = $derived(plan !== null || counter !== undefined);

	// The exercise under way, read from today's rows so that leaving the screen does not lose it.
	const current = $derived.by((): Rec | undefined => {
		if (!sets || line !== undefined) return undefined;
		return ordered.find(
			(row) =>
				dayOf(row) === today &&
				done(row) &&
				(grouping === undefined || sameValue(row.data[grouping.id], groupValue))
		);
	});

	function keyValue(field: FieldDef): Value {
		if (field.id === grouping?.id) return groupValue;
		if (field.id in edits) return edits[field.id] ?? null;
		if (line?.planned != null) return line.planned.data[field.id] ?? null;
		return sticky[field.id] ?? current?.data[field.id] ?? null;
	}

	const picked = $derived(
		keys.flatMap((field) => {
			const value = keyValue(field);
			return blank(value) ? [] : [{ field, value }];
		})
	);

	const formDay = $derived.by((): string => {
		const picked = dateField === undefined ? undefined : edits[dateField.id];
		return typeof picked === 'string' ? picked.slice(0, 10) : today;
	});
	const held = $derived(sets && picks.day === formDay ? picks.values : {});

	function planValue(field: FieldDef): Value {
		return NOT_CARRIED.has(field.type) ? null : (line?.planned?.data[field.id] ?? null);
	}

	/** What a field shows before it is touched. */
	function carried(field: FieldDef): Value {
		return field.id in held ? (held[field.id] ?? null) : planValue(field);
	}

	function shown(field: FieldDef): Value {
		if (field.id in edits) return edits[field.id] ?? null;
		if (field.id in filled) return filled[field.id] ?? null;
		return carried(field);
	}

	const reference = $derived.by((): Rec | undefined => {
		if (line?.planned != null) return line.planned;
		if (grouping !== undefined && items.some((field) => blank(keyValue(field)))) return undefined;
		return lastLike(
			ordered,
			done,
			items.map((field) => ({ field, value: keyValue(field) })),
			title === undefined ? undefined : { field: title, value: shown(title) }
		);
	});

	const count = $derived.by((): number | null => {
		if (counter === undefined) return null;
		const planned = line?.planned?.data[counter.id];
		if (typeof planned === 'number') return planned;
		const same = logged.filter(
			(row) =>
				dayOf(row) === today &&
				items.every((field) => sameValue(row.data[field.id], keyValue(field)))
		);
		return nextCount(counter, same);
	});

	// A named thing leads with its name, its keys where the view puts them; sets lead with the keys.
	const headed = $derived(title !== undefined && !sets);

	// What nobody changes from set to set waits under "More".
	const folded = $derived.by((): Set<string> => {
		if (!sets) return new Set();
		const rest = others.filter(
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
	const offered = $derived(others.filter(unfoldedOnly));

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
			nameKey ?? title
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

	// A number's unit is said beside its box, so the box holds the number alone.
	function boxed(field: FieldDef, value: Value): string {
		if (typeof value !== 'number' || field.type === 'duration') return editText(field, value);
		return formatNumber(value, {
			edit: true,
			decimals: field.decimals ?? null,
			grouping: field.grouping !== false
		});
	}

	function textOf(field: FieldDef): string {
		if (field.id in texts) return texts[field.id];
		const value = shown(field);
		if (value === null) return '';
		return STEPPED.has(field.type) ? boxed(field, value) : editText(field, value);
	}

	const unreadable = (field: FieldDef): boolean =>
		field.id in texts && readValue(field, texts[field.id]) === undefined;

	const invalid = $derived(others.filter(unreadable));

	function type(field: FieldDef, text: string): void {
		typing(field);
		texts[field.id] = text;
		edits[field.id] = readValue(field, text) ?? null;
		left[field.id] = false;
		if (field.id === title?.id) filled = offers = {};
	}

	function set(field: FieldDef, value: Value): void {
		typing(field);
		edits[field.id] = value;
		delete texts[field.id];
	}

	function placeholderOf(field: FieldDef): Value {
		return STEPPED.has(field.type) ? (reference?.data[field.id] ?? null) : null;
	}

	function step(field: FieldDef, direction: 1 | -1): void {
		const current = shown(field) ?? placeholderOf(field);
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
		set(field, option.key);
		if (field.id !== title?.id) return;
		offers = {};
		filled = described(all, ordered, field, option.key, fixed);
		void focusAfter(field);
	}

	// The pick whose values are still on their way: a row added meanwhile gets them when they land.
	let picking: { field: FieldDef; found: Found } | null = null;

	async function pickedOutside(field: FieldDef, found: Found): Promise<void> {
		set(field, found.title);
		if (field.id === title?.id) filled = offers = {};
		const asked = { field, found };
		picking = asked;
		void focusAfter(field);
		const item = await fetchPicked(field, found);
		if (picking !== asked) return;
		picking = null;
		if (item === null || shown(field) !== found.title) return;
		const picked = pickedValues(app.ws, field, item);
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
		if (field === undefined) filled[id] = value;
		else set(field, value);
	}
	// Offers whose field has no box on screen are made under the name, with the field said.
	const loose = $derived(
		Object.keys(offers).filter((id) => !inputs.some((field) => field.id === id))
	);

	// What a suggestion filled that the form has no field for: said under the name, stored with the row.
	const unseen = $derived(
		all.filter((field) => field.id in filled && !fields.some((other) => other.id === field.id))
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
				keys.every((field) => !blank(keyValue(field))) &&
				measured.every((field) => !fields.includes(field) || !blank(shown(field)))
			);
		}
		if (nameKey !== undefined && !blank(keyValue(nameKey))) return true;
		if (title !== undefined) return !blank(shown(title));
		return others.some((field) => !blank(shown(field)));
	});

	const why = $derived.by((): string => {
		if (ready) return '';
		if (invalid.length > 0) return words.unreadable(invalid.map((field) => field.name).join(', '));
		const wanted = sets
			? [
					...keys.filter((field) => blank(keyValue(field))),
					...measured.filter((field) => fields.includes(field) && blank(shown(field)))
				]
			: [title ?? others[0]].filter((field) => field !== undefined);
		return words.missing(wanted.map((field) => field.name).join(', '));
	});

	// The grey numbers of the boxes on screen, which one tap takes as they are.
	const hinted = $derived(
		inputs.filter(
			(field) =>
				STEPPED.has(field.type) &&
				!keyIds.has(field.id) &&
				shown(field) === null &&
				!texts[field.id] &&
				placeholderOf(field) !== null
		)
	);

	function reuse(): void {
		// Every hint is read before the first is taken: a taken value can change the reference.
		const taken = hinted.map((field) => [field, placeholderOf(field)] as const);
		for (const [field, value] of taken) set(field, value);
	}

	// A table filled by a source takes no rows from here: its history stays to open.
	const adds = $derived.by(() => {
		void app.version;
		return app.canAddRows(tableId);
	});

	onMount(() => openedForm('form'));

	let lastAdded = { at: 0, row: '' };
	let fading: ReturnType<typeof setTimeout> | undefined;

	// On a phone the bottom bar holds this form's button.
	$effect(() => {
		shell.form = { ready, hint: asked && !ready ? why : '', add: commit };
		return () => {
			shell.form = null;
		};
	});

	function commit(): void {
		if (!ready) {
			// The second tap of a double tap finds the form just emptied.
			if (Date.now() - lastAdded.at < 500) return;
			asked = true;
			refused('add', invalid.length > 0 ? 'unreadable' : 'incomplete');
			for (const field of invalid) left[field.id] = true;
			return;
		}
		asked = false;
		const row: Record<string, Value> = {};
		const put = (id: string, value: Value): void => {
			if (!blank(value)) row[id] = value;
		};
		for (const field of keys) put(field.id, keyValue(field));
		for (const [id, value] of Object.entries(filled)) put(id, value);
		for (const field of others) put(field.id, shown(field));
		if (counter !== undefined) put(counter.id, count);

		// A double tap would log the same set twice; quick taps through a plan log a new set each.
		const same = JSON.stringify(Object.entries(row).filter(([id]) => id !== counter?.id));
		if (same === lastAdded.row && Date.now() - lastAdded.at < 500) return;
		lastAdded = { at: Date.now(), row: same };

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
		const group = app.apply([...choiceChanges(app.ws, row), ...changes], tableWords.rowAdded);
		addedRow('form', ids[0], group?.id);
		if (picking !== null && row[picking.field.id] === picking.found.title) {
			void fillRow(group, tableWords.rowAdded, ids[0], picking.field, picking.found);
		}
		picking = null;

		sticky = sets ? Object.fromEntries(keys.map((field) => [field.id, row[field.id] ?? null])) : {};
		const date = dateField === undefined ? undefined : edits[dateField.id];
		// A day picked by hand stays for the next set of that session.
		edits = sets && dateField !== undefined && date !== undefined ? { [dateField.id]: date } : {};
		texts = {};
		filled = {};
		offers = {};
		left = {};
		opened = [];
		kept = [];
		over = {};
		if (chosen !== FREE) chosen = null;

		flashed = ids[0] ?? null;
		clearTimeout(fading);
		fading = setTimeout(() => (flashed = null), 2000);
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		showToast(tableWords.rowAdded, group?.id ?? null);
	}

	function onkeydown(event: KeyboardEvent): void {
		const box = event.target;
		if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
		// EntryKey's new choice has a form of its own to submit.
		if (!(box instanceof HTMLInputElement) || box.closest('form') !== null) return;
		event.preventDefault();
		if (box.enterKeyHint === 'next') {
			const boxes = [...(form?.querySelectorAll<HTMLElement>(BOXES) ?? [])];
			boxes[boxes.indexOf(box) + 1]?.focus();
		} else {
			commit();
		}
	}

	function pickKey(field: FieldDef, value: Value): void {
		edits[field.id] = value;
		showAll = false;
		if (field.id !== grouping?.id) return;
		chosen = null;
		sticky = {};
		picks = { day: '', values: {} };
		kept = [];
		for (const item of items) delete edits[item.id];
	}

	function choose(next: PlanLine): void {
		if (next.logged !== null) {
			open(next.logged);
		} else if (next.planned !== null) {
			chosen = next.planned.id;
			const date = dateField === undefined ? undefined : edits[dateField.id];
			edits = grouping !== undefined && grouping.id in edits ? { [grouping.id]: groupValue } : {};
			if (dateField !== undefined && date !== undefined) edits[dateField.id] = date;
			texts = {};
			kept = [];
			over = {};
		}
	}

	function another(): void {
		kept = [];
		sticky = Object.fromEntries(items.map((field) => [field.id, keyValue(field)]));
		chosen = FREE;
	}

	function open(row: Rec): void {
		rowId = row.id;
		rowOpen = true;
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
		if (roomy.current) return all.filter(usable).slice(0, 6);
		const numbers = others.filter(
			(field) => usable(field) && (isNumeric(field.type) || field.type === 'rating')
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
					: roomy.current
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

	function revealLine(node: HTMLElement, on: boolean): { update(on: boolean): void } {
		const show = (now: boolean): void => {
			// Only where the plan scrolls on its own: on a phone this would pull the page off the form.
			if (now && roomy.current) node.scrollIntoView({ block: 'nearest' });
		};
		show(on);
		return { update: show };
	}

	const planned = $derived(
		(roomy.current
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
				? gridWords.invalid[field.type](texts[field.id])
				: field.type === 'duration'
					? gridWords.invalid.duration(texts[field.id])
					: gridWords.invalid.number(texts[field.id])}
		</p>
	{/if}
{/snippet}

{#snippet key(field: FieldDef)}
	<EntryKey
		{field}
		value={keyValue(field)}
		used={usedOf(field)}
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
	<div class="flex min-w-0 flex-col gap-1">
		{#if keyIds.has(field.id)}
			{@render key(field)}
		{:else if STEPPED.has(field.type)}
			{@const hint = placeholderOf(field)}
			<span class="flex min-w-0 items-baseline justify-between gap-2 text-sm">
				<label for="entry-{field.id}" class="truncate text-ink-3">{field.name}</label>
				{#if !sets && value === null && hint !== null && reference !== undefined && measured.length === 1}
					<button
						type="button"
						class="shrink-0 rounded-box text-ink-3 transition-colors motion hover:underline pointer-coarse:-mt-6 pointer-coarse:-mb-1 pointer-coarse:pt-6 pointer-coarse:pb-1 {focus}"
						onclick={() => reference && open(reference)}
					>
						{words.lastValue(formatValue(field, hint), dayName(dayOf(reference)))}
					</button>
				{/if}
			</span>
			<Stepper
				id="entry-{field.id}"
				label={field.name}
				text={textOf(field)}
				placeholder={hint === null ? undefined : boxed(field, hint)}
				unit={field.type === 'currency' || field.type === 'percent' || field.unit
					? formatValue(field, 0).replace(/[\d\s., ]/gu, '')
					: undefined}
				inputmode={field.type === 'duration' ? 'text' : 'decimal'}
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
		<CellValue {field} value={row.data[field.id]} wrap={roomy.current} />
	{/if}
{/snippet}

{#if fields.length === 0}
	<Empty text={words.noEntryFields} />
{:else}
	<div
		class="flex min-h-full flex-col lg:grid lg:h-full lg:min-h-0 {adds
			? 'lg:grid-cols-[var(--spacing-entry)_minmax(0,1fr)]'
			: 'lg:grid-cols-1'}"
	>
		{#if adds}
			<div class="flex shrink-0 flex-col lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-rule">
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
				>
					{#if !headed}
						{#if grouping !== undefined}
							{@render key(grouping)}
						{/if}

						{#if line?.planned != null}
							<div class="flex items-baseline justify-between gap-2">
								<h3 class="flex min-w-0 gap-2 truncate font-semibold">
									{#each items as field (field.id)}
										{@render named(field, line.planned.data[field.id])}
									{/each}
								</h3>
								{#if counter !== undefined}
									<span class="shrink-0 text-ink-3">{counter.name} {count}</span>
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

					{#if (sets || (measured.length > 1 && keys.length > 0 && picked.length === keys.length)) && reference !== undefined && summary(reference) !== ''}
						<p class="flex items-center justify-between gap-2 text-sm text-ink-3">
							<button
								type="button"
								class="min-w-0 rounded-box text-left transition-colors motion hover:underline {touchArea} {focus}"
								onclick={() => reference && open(reference)}
							>
								{words.ofDay(dayName(dayOf(reference)))}
								<b class="font-semibold text-ink">{summary(reference)}</b>
							</button>
							{#if hinted.length > 0}
								<button type="button" class="{chip} {chipOff} -my-1.5 text-base" onclick={reuse}>
									{words.reuse}
								</button>
							{/if}
						</p>
					{/if}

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

					{#if pictures.length + notes.length + checks.length + choicesCarried.length + folded.size > 0 || dateField !== undefined}
						<div class="flex flex-wrap items-start gap-1.5">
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
							{#if dateField !== undefined}
								{@const day = dateField}
								<DateInput
									id="entry-{day.id}"
									field={day}
									label={day.name}
									asChip
									bind:value={
										() => edits[day.id] ?? filled[day.id] ?? stamp(day),
										(next) => {
											if (next === null) delete edits[day.id];
											else edits[day.id] = next;
										}
									}
								/>
							{/if}
						</div>
					{/if}

					{#each others.filter((field) => !inputs.includes(field)) as field (field.id)}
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

					<Tooltip text={why || undefined} side="top">
						{#snippet children(props)}
							<Button
								{...props}
								variant="primary"
								class="min-w-0 shrink-0 self-end {docked ? 'max-sm:hidden' : ''}"
								aria-disabled={!ready}
								onclick={commit}
							>
								<span class="truncate" aria-live="polite">
									{asked && !ready ? why : words.add}
								</span>
							</Button>
						{/snippet}
					</Tooltip>
				</div>
			</div>
		{/if}

		<div
			class="flex min-w-0 flex-col border-t border-rule lg:min-h-0 lg:overflow-auto lg:border-t-0"
			role="group"
			aria-label={words.lastTime}
		>
			{#if rowsHref !== undefined && !wideScreen.current}
				<Row href={rowsHref} value={formatNumber(app.ws.rows(tableId).length)}>{words.allRows}</Row>
			{/if}
			{#if plan !== null}
				<div class="grid shrink-0 text-ink-3" style:grid-template-columns={planned}>
					<div class="sticky top-0 z-10 col-span-full grid grid-cols-subgrid bg-raised">
						{#if roomy.current}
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
								{words.today}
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
								{words.today}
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
							{@const on = item === line}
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
								onclick={() => choose(item)}
							>
								{#if roomy.current}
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
					wrap={roomy.current}
					lit={(row) => row.id === flashed}
					onpick={open}
				>
					{#snippet head(at)}
						{@const field = at === 0 ? readDay : dated[at]}
						<span
							class="block {roomy.current ? '' : 'truncate'} {numbered(at) ? 'text-right' : ''}"
						>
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
								class="block tabular-nums {roomy.current ? '' : 'truncate'} {numbered(at)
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
