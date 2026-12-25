import { navigating } from '$app/state';
import type { Attachment } from 'svelte/attachments';

// The layers on screen (sheet, menu, dialog, photo), the latest last: Back closes them before it leaves the page.
const closers: { close: () => void; node: Element }[] = [];

const MARK = 'torsel.layer';

// The history index of the guard: a copy of the page's own entry, which SvelteKit's popstate ignores.
let guardAt = -1;
let leftAt = -1;
let ignored = 0;
let pending: ReturnType<typeof setTimeout> | undefined;

const marked = (state: unknown): boolean =>
	typeof state === 'object' && state !== null && MARK in state;

const at = (): number => navigation.currentEntry?.index ?? -1;

// Nothing takes the guard out when its layer closes: history.back() is late, and would cancel a navigation started meanwhile.
function guard(): void {
	clearTimeout(pending);
	if (closers.length === 0) return;
	if (navigating.to !== null) {
		pending = setTimeout(guard, 50);
		return;
	}
	if (!marked(history.state)) history.pushState({ ...history.state, [MARK]: true }, '');
	guardAt = at();
}

/** Makes Back call `close` while the element it is attached to is on screen. */
export function backLayer(close: () => void): Attachment {
	return (node) => {
		const layer = { close, node };
		closers.push(layer);
		// At once: a Back pressed before the guard is in would leave the page under the layer.
		queueMicrotask(guard);
		return () => {
			closers.splice(closers.indexOf(layer), 1);
		};
	};
}

/** What Back would close first. */
export const topLayer = (): Element | undefined => closers.at(-1)?.node;

/** Whether Back has nothing left to do but drop a spent guard on the first page. */
export const atSpentGuard = (): boolean =>
	closers.length === 0 && marked(history.state) && at() === 1;

function onpopstate(event: PopStateEvent): void {
	if (ignored > 0) {
		ignored -= 1;
		return;
	}
	if (marked(event.state)) {
		// Back or Forward into a guard with nothing to close: carry on the same way.
		const back = at() < leftAt;
		guardAt = at();
		if (closers.length > 0) return;
		if (back) {
			// Its popstate is this same Back: not to be taken for another one out of the guard.
			ignored += 1;
			guardAt = -1;
			history.back();
		} else {
			history.forward();
		}
		return;
	}
	if (leftAt !== guardAt || at() !== guardAt - 1) return;
	guardAt = -1;
	if (closers.length === 0) {
		history.back();
		return;
	}
	closers.at(-1)?.close();
	// A layer that stayed (a sheet asking before it drops a draft) takes the guard back: forward needs no user gesture, a push would.
	setTimeout(() => {
		if (closers.length > 0 && !marked(history.state)) {
			ignored += 1;
			guardAt = at() + 1;
			history.forward();
		}
	}, 50);
}

export function followBack(): () => void {
	const onleave = (event: NavigationCurrentEntryChangeEvent): void => {
		leftAt = event.from.index;
	};
	// A reload keeps the entry it was on.
	if (marked(history.state)) guardAt = at();
	navigation.addEventListener('currententrychange', onleave);
	addEventListener('popstate', onpopstate);
	return () => {
		navigation.removeEventListener('currententrychange', onleave);
		removeEventListener('popstate', onpopstate);
	};
}

/** A link up to `href` goes back in history when that is where one came from, so Back does not return here. */
export function goUp(event: MouseEvent & { currentTarget: HTMLAnchorElement }): void {
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
	const entries = navigation.entries();
	let from = at() - 1;
	while (from >= 0 && entries[from].url === location.href) from -= 1;
	if (from < 0 || entries[from].url !== event.currentTarget.href) return;
	event.preventDefault();
	history.back();
}
