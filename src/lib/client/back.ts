import { navigating } from '$app/state';
import type { Attachment } from 'svelte/attachments';

// The layers on screen (sheet, menu, dialog, photo), the latest last: Back closes them before it leaves the page.
const closers: (() => void)[] = [];

const MARK = 'torsel.layer';

// Whether the current history entry is the guard: a copy of the page's own, which SvelteKit's popstate ignores.
let guarded = false;
let ignored = 0;
let pending: ReturnType<typeof setTimeout> | undefined;

const marked = (state: unknown): boolean =>
	typeof state === 'object' && state !== null && MARK in state;

// Late, so that a menu item which closes its menu and navigates gets to navigate first.
function later(): void {
	clearTimeout(pending);
	pending = setTimeout(settle, 50);
}

function settle(): void {
	if (navigating.to !== null) {
		later();
		return;
	}
	guarded = marked(history.state);
	if (closers.length > 0 && !guarded) {
		history.pushState({ ...history.state, [MARK]: true }, '');
		guarded = true;
	} else if (closers.length === 0 && guarded) {
		guarded = false;
		ignored += 1;
		history.back();
	}
}

/** Makes Back call `close` while the element it is attached to is on screen. */
export function backLayer(close: () => void): Attachment {
	return () => {
		closers.push(close);
		// At once: a Back pressed before the guard is in would leave the page under the layer.
		queueMicrotask(settle);
		return () => {
			closers.splice(closers.lastIndexOf(close), 1);
			later();
		};
	};
}

function onpopstate(event: PopStateEvent): void {
	if (ignored > 0) {
		ignored -= 1;
		return;
	}
	const stale = marked(event.state);
	if (!guarded || stale) {
		guarded = stale;
		// A guard left behind by a navigation: there is nothing on screen for it.
		if (stale && closers.length === 0) later();
		return;
	}
	guarded = false;
	closers.at(-1)?.();
	// A layer that stayed (a sheet asking before it drops a draft) takes the guard back: forward needs no user gesture, a push would.
	setTimeout(() => {
		if (closers.length > 0 && !marked(history.state)) {
			guarded = true;
			ignored += 1;
			history.forward();
		}
	}, 50);
}

export function followBack(): () => void {
	addEventListener('popstate', onpopstate);
	return () => removeEventListener('popstate', onpopstate);
}
