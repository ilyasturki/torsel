import { goto } from '$app/navigation';

import { blankTable } from '../core/actions.ts';
import { exportOf } from '../core/backup.ts';
import { toCsv } from '../core/csv.ts';
import { names } from '../i18n/names.ts';
import { shell as words } from '../i18n/shell.ts';
import { app } from './app.svelte.ts';
import { tableUrl } from './nav.ts';
import { applyWithUndo } from './toast.svelte.ts';
import { viewCells } from '../views/grid.ts';
import { formulaHits } from '../views/rules.ts';

export type ImportStart = { file?: File; text?: string; into: string | null };

export const shell = $state({
	newRow: false,
	/** The draft each row sheet on screen writes to. */
	rowSheets: [] as string[],
	/** The table the home opens a row dialog for, when that table has no entry view. */
	addingTo: null as string | null,
	importing: null as ImportStart | null,
	/** A table asked for and not yet named: nothing is created until it is. */
	askingTable: null as { base?: string } | null,
	addingField: false,
	switching: false,
	renamingTable: null as string | null,
	/** The form on screen, whose Add a phone shows in its bottom bar. */
	form: null as {
		ready: boolean;
		hint: string;
		add: () => void;
		/** In place of "Add" where the press does something else. */
		label?: string;
		/** Nothing to add yet: the bar holds no button for it. */
		onward?: boolean;
		hidden?: boolean;
		/** Drops what the form stands on. */
		remove?: () => void;
	} | null,
	/** A chart just added, which opens on its first setting. */
	freshChart: null as string | null
});

export function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
	);
}

/** The text of a paste holding more than one cell, null for a plain word to type in. */
export function pastedCells(event: ClipboardEvent): string | null {
	const text = event.clipboardData?.getData('text/plain') ?? '';
	return /[\t\n]/u.test(text.trim()) ? text : null;
}

export function startTable(baseId?: string): void {
	shell.askingTable = { base: baseId };
}

export function createTable(name: string, baseId?: string): void {
	const made = blankTable(app.ws, names, baseId, name);
	applyWithUndo(made.changes, words.tableCreated(made.name));
	shell.addingField = true;
	void goto(tableUrl(made.id, made.viewIds[0]));
}

/** A table's entry form: its entry view, else a new row's dialog where you stand. */
export function logTo(tableId: string): void {
	const entry = app.ws.views(tableId).find((view) => view.type === 'entry');
	if (entry !== undefined) {
		void goto(tableUrl(tableId, entry.id));
		return;
	}
	shell.addingTo = tableId;
	shell.newRow = true;
}

export function download(name: string, content: string, type: string): void {
	const url = URL.createObjectURL(new Blob([content], { type }));
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
}

/** A table as its grid view shows it, the first grid when no view is given. */
export function downloadCsv(tableId: string, viewId: string | null): void {
	const table = app.ws.table(tableId);
	const views = app.ws.views(tableId);
	const view =
		views.find((candidate) => candidate.id === viewId) ??
		views.find((candidate) => candidate.type === 'grid');
	if (table === undefined || view === undefined) return;
	const cells = viewCells(
		app.ws,
		table.id,
		view,
		app.computed(table.id),
		formulaHits((stored) => app.formulaPreview(table.id, stored))
	);
	// A byte-order mark is how Excel knows the file is UTF-8.
	download(`${table.name.replace(/[\\/:*?"<>|]/gu, '-')}.csv`, `﻿${toCsv(cells)}`, 'text/csv');
}

export function downloadBackup(): void {
	download(
		`torsel-${new Date().toISOString().slice(0, 10)}.json`,
		exportOf(app.ws),
		'application/json'
	);
}
