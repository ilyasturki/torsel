import { blank, sameValue } from '../core/entry.ts';
import type { FieldDef, Value } from '../core/model.ts';
import type { Workspace } from '../core/workspace.ts';
import { storedDraft, storedKeys } from './drafts.ts';
import { editText, readValue } from './format.ts';

type Drafted = {
	edits?: Record<string, Value>;
	texts?: Record<string, string>;
	filled?: Record<string, Value>;
	values?: Record<string, Value>;
	text?: string;
	row?: string;
	field?: string;
	value?: Value;
	/** A form's: whether it holds more than the picks a new row starts from. */
	said?: boolean;
};

/** The table a draft would still miss: none once it is gone, or nothing typed remains. */
function draftedTable(ws: Workspace, key: string): string | undefined {
	const [kind, id, part] = key.split('.');
	const draft = storedDraft<Drafted>(key);
	if (draft === null) return undefined;
	const view = kind === 'entry' || kind === 'offer' ? ws.view(id) : undefined;
	const row = kind === 'offer' && view === undefined ? ws.live(id) : undefined;
	const table = ws.table(view?.table ?? row?.parent ?? id);
	if (table === undefined) return undefined;
	const typed = {
		entry: () =>
			draft.said ??
			[draft.edits, draft.texts, draft.filled].some((part) =>
				Object.values(part ?? {}).some((value) => !blank(value))
			),
		row: () => part === '' || ws.live(part) !== undefined,
		grid: () =>
			(draft.row === '' || ws.live(draft.row ?? '') !== undefined) &&
			ws.field(draft.field ?? '') !== undefined,
		offer: () => offered(draft, ws.field(part), row?.data[part])
	}[kind];
	return typed?.() ? table.id : undefined;
}

/** A typed text set aside, unless the value has since caught up with it. */
function offered(offer: Drafted, field: FieldDef | undefined, kept: Value | undefined): boolean {
	if (field === undefined || !offer.text?.trim()) return false;
	if (kept === undefined) return true;
	const value = offer.value === undefined ? readValue(field, offer.text) : offer.value;
	return !sameValue(value, kept) && offer.text !== editText(field, kept);
}

/** One table per draft holding typed text that is in no record yet. */
export function typedTables(ws: Workspace, keys: string[] = storedKeys()): string[] {
	return keys.map((key) => draftedTable(ws, key)).filter((id) => id !== undefined);
}
