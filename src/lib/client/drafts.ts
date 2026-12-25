// localStorage, not the IndexedDB store: written at every keystroke, and whole when the page dies.
const PREFIX = 'torsel.draft.';

// Set while another account uses this device: the owner's typed text waits, unseen and untouched.
const HIDDEN = 'torsel.draftsHidden';

const hidden = (): boolean => localStorage.getItem(HIDDEN) !== null;

/** Whether the store here was last seen with another account on the device. */
export const anothersHere = (): boolean => hidden();

/** Whoever typed it, shown or not. */
export function storedDraft<T>(key: string): T | null {
	try {
		const stored = localStorage.getItem(PREFIX + key);
		return stored === null ? null : (JSON.parse(stored) as T);
	} catch {
		return null;
	}
}

export function readDraft<T>(key: string): T | null {
	try {
		return hidden() ? null : storedDraft<T>(key);
	} catch {
		return null;
	}
}

export function writeDraft(key: string, draft: unknown): void {
	try {
		if (!hidden()) localStorage.setItem(PREFIX + key, JSON.stringify(draft));
	} catch {
		// A full disk: the editor on screen still holds the text.
	}
}

export function dropDraft(key: string): void {
	if (!hidden()) localStorage.removeItem(PREFIX + key);
}

export function storedKeys(prefix = ''): string[] {
	return Object.keys(localStorage)
		.filter((key) => key.startsWith(PREFIX + prefix))
		.map((key) => key.slice(PREFIX.length));
}

export function draftKeys(prefix = ''): string[] {
	return hidden() ? [] : storedKeys(prefix);
}

/** True when that changes what a screen already drawn should show. */
export function hideDrafts(hide: boolean): boolean {
	if (hide === hidden()) return false;
	if (hide) localStorage.setItem(HIDDEN, '1');
	else localStorage.removeItem(HIDDEN);
	return storedKeys().length > 0;
}

export function dropDrafts(): void {
	for (const key of storedKeys()) localStorage.removeItem(PREFIX + key);
	localStorage.removeItem(HIDDEN);
}
