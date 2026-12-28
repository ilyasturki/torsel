import { noChoice, type WideChoice } from './wide.ts';

const KEY = 'torsel.wide';

function load(): Record<string, WideChoice> {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		if (typeof saved !== 'object' || saved === null) return {};
		return Object.fromEntries(
			Object.entries(saved).map(([table, choice]) => [table, { ...noChoice, ...choice }])
		);
	} catch {
		return {};
	}
}

/** What each table shows on this device: a column spread out is no change to the view. */
const chosen = $state<Record<string, WideChoice>>(load());

export const choiceOf = (table: string): WideChoice => chosen[table] ?? noChoice;

export function choose(table: string, patch: Partial<WideChoice>): void {
	const next = { ...choiceOf(table), ...patch };
	if (!next.plain && next.open.length === 0 && next.kept.length === 0) delete chosen[table];
	else chosen[table] = next;
	try {
		localStorage.setItem(KEY, JSON.stringify(chosen));
	} catch {
		// Private windows refuse storage; the choice then lasts the session.
	}
}

/** Every column, or folded again as the data says. */
export const togglePlain = (table: string): void =>
	choose(table, { plain: !choiceOf(table).plain, open: [], kept: [] });
