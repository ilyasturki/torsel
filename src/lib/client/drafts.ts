// localStorage, not the IndexedDB store: written at every keystroke, and whole when the page dies.
const PREFIX = 'torsel.draft.';

export function readDraft<T>(key: string): T | null {
	try {
		const stored = localStorage.getItem(PREFIX + key);
		return stored === null ? null : (JSON.parse(stored) as T);
	} catch {
		return null;
	}
}

export function writeDraft(key: string, draft: unknown): void {
	try {
		localStorage.setItem(PREFIX + key, JSON.stringify(draft));
	} catch {
		// A full disk: the editor on screen still holds the text.
	}
}

export function dropDraft(key: string): void {
	localStorage.removeItem(PREFIX + key);
}

export function draftKeys(prefix = ''): string[] {
	return Object.keys(localStorage)
		.filter((key) => key.startsWith(PREFIX + prefix))
		.map((key) => key.slice(PREFIX.length));
}

export function dropDrafts(): void {
	draftKeys().forEach(dropDraft);
}
