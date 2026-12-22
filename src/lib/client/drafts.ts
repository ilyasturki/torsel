// localStorage, not the IndexedDB store: written on each keystroke, and kept when the app is killed.
const KEY = 'torsel.drafts';

function all(): Record<string, unknown> {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return stored !== null && typeof stored === 'object' ? { ...stored } : {};
	} catch {
		return {};
	}
}

/** What a form of this view held when it was left. */
export function readDraft<T>(view: string): T | null {
	return (all()[view] as T | undefined) ?? null;
}

export function keepDraft(view: string, draft: object | null): void {
	const drafts = all();
	if (draft === null) delete drafts[view];
	else drafts[view] = draft;
	try {
		localStorage.setItem(KEY, JSON.stringify(drafts));
	} catch {
		// Private windows can refuse storage: the form then lasts as long as the screen.
	}
}

export function dropDrafts(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// No storage, no drafts.
	}
}
