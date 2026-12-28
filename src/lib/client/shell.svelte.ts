import { goto } from '$app/navigation';

import { blankTable } from '../core/actions.ts';
import { exportOf } from '../core/backup.ts';
import { toCsv } from '../core/csv.ts';
import { DISCOVER } from '../discover/ids.ts';
import { names } from '../i18n/names.ts';
import { shell as words } from '../i18n/shell.ts';
import { app } from './app.svelte.ts';
import { ownSpace } from './examples.ts';
import { showSpace, shownSpace } from './space.svelte.ts';
import { tableUrl } from './nav.ts';
import { viewCells } from '../views/grid.ts';
import { formulaHits } from '../views/rules.ts';

export type ImportStart = { file?: File; text?: string; into: string | null };

export const shell = $state({
	newRow: false,
	/** Typed for the person into the assistant's box, which opens on it. */
	draft: null as string | null,
	/** The draft each row sheet on screen writes to. */
	rowSheets: [] as string[],
	/** Raised to open again the sheets closed on a draft. */
	reopen: 0,
	importing: null as ImportStart | null,
	addingField: false,
	rules: null as 'filter' | 'colors' | null,
	/** The column the filter panel is asked to open on. */
	filterColumn: null as string | null,
	switching: false,
	searching: false,
	renamingTable: null as string | null,
	/** A table just made, whose name is typed in its title, and the step that made it. */
	namingTable: null as { table: string; step: number | undefined } | null,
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
		removeLabel?: string;
	} | null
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

export function startTable(baseId = shownSpace()): void {
	const own = baseId === DISCOVER ? ownSpace() : undefined;
	const made = blankTable(app.ws, names, own?.id ?? baseId);
	const changes = [...(own?.changes ?? []), ...made.changes];
	const step = app.apply(changes, words.tableCreated(made.name))?.id;
	if (own !== undefined) showSpace(own.id);
	shell.namingTable = { table: made.id, step };
	void goto(tableUrl(made.id, made.viewIds[0]));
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
