import { untrack } from 'svelte';

import type { Change } from '../core/model.ts';
import type { Group } from './app.svelte.ts';
import { shell as words } from '../i18n/shell.ts';
import { app } from './app.svelte.ts';

// An undo is a step of the history, or what takes back a change kept out of it.
type ToastAction =
	{ kind: 'undo'; group: number } | { kind: 'undo'; run: () => void } | { kind: 'redo' };

export const toast = $state({ text: '', action: null as ToastAction | null, seq: 0 });

// Apart from the toast, which the next change replaces: this one goes only when dismissed.
export const notice = $state({ text: '' });

export function keepNotice(text: string): void {
	if (notice.text.includes(text)) return;
	notice.text = notice.text === '' ? text : `${notice.text} ${text}`;
}

export const sheets = $state({ open: 0 });

export function holdSheet(): () => void {
	untrack(() => (sheets.open += 1));
	return () => untrack(() => (sheets.open -= 1));
}

const LASTS = 5000;

let timer: ReturnType<typeof setTimeout> | undefined;
let shownAt = 0;
let held = false;

function arm(): void {
	clearTimeout(timer);
	if (!held && toast.text !== '') timer = setTimeout(dismissToast, LASTS);
}

export function dismissToast(): void {
	clearTimeout(timer);
	toast.text = '';
	toast.action = null;
}

/** Under a pointer or a finger, the toast waits. */
export function holdToast(on: boolean): void {
	held = on;
	arm();
}

function show(text: string, action: ToastAction | null): void {
	shownAt = Date.now();
	toast.text = text;
	toast.action = action;
	toast.seq += 1;
	arm();
}

export function showToast(text: string, undo: number | (() => void) | null = null): void {
	show(
		text,
		undo === null
			? null
			: typeof undo === 'function'
				? { kind: 'undo', run: undo }
				: { kind: 'undo', group: undo }
	);
}

/** A person's change, with its Undo in the toast; typing in a grid cell applies quietly instead. */
export function applyWithUndo(changes: Change[], label: string): Group | null {
	const group = app.apply(changes, label);
	if (group !== null) showToast(label, group.id);
	return group;
}

/** The last change, or the one `id` names. */
export function undoChange(id?: number): void {
	const group = app.undo(id);
	if (group === undefined) show(words.nothingToUndo, null);
	else if (group === null) show(words.syncedRefused, null);
	else if (group.done === 'none') show(words.leftAlone, null);
	else show((group.done === 'some' ? words.undidSome : words.undid)(group.label), { kind: 'redo' });
}

export function redoChange(): void {
	const group = app.redo();
	if (group === undefined) show(words.nothingToRedo, null);
	else if (group === null) show(words.syncedRefused, null);
	else if (group.done === 'none') show(words.leftAlone, null);
	else {
		const said = group.done === 'some' ? words.redidSome : words.redid;
		show(said(group.label), { kind: 'undo', group: group.id });
	}
}

/** A toast from before a sheet opened would cover its footer; one the sheet's own change raised stays. */
export function dismissEarlierToast(): void {
	if (Date.now() - shownAt > 1000) dismissToast();
}

// The toast an action put up, and when: the second of a double tap lands on it.
let answer = { seq: 0, at: 0 };

export function runToastAction(): void {
	const action = toast.action;
	if (action === null || (toast.seq === answer.seq && Date.now() - answer.at < 300)) return;
	if ('run' in action) {
		dismissToast();
		action.run();
	} else if (action.kind === 'undo') undoChange(action.group);
	else redoChange();
	answer = { seq: toast.seq, at: Date.now() };
}
