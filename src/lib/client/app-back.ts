import type { BackButtonListenerEvent, EdgeGestureListenerEvent } from '@capacitor/app';

import { navigating } from '$app/state';

import { atSpentGuard, topLayer } from './back.ts';
import { skipMove } from './moves.ts';

type Kept = { node: HTMLElement; scrolls: [number, number][] };
type Held = { node: HTMLElement; under: HTMLElement | null; screen: boolean; side: 1 | -1 };

// The screens left behind, as they looked: what a Back gesture uncovers.
const kept = new Map<string, Kept>();
const EASED =
	'transform var(--slow) var(--ease), translate var(--slow) var(--ease), opacity var(--slow) var(--ease), visibility var(--slow)';

let held: Held | null = null;
let landing: (() => void) | null = null;
let leaving = false;

const screen = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-screen]');

export function keepScreen(path: string): void {
	const node = screen();
	if (!import.meta.env.APP_BUILD || node === null) return;
	const scrolls = [...node.querySelectorAll('*')].flatMap((element, at): [number, number][] =>
		element.scrollTop > 0 ? [[at, element.scrollTop]] : []
	);
	const copy = node.cloneNode(true) as HTMLElement;
	delete copy.dataset.screen;
	copy.inert = true;
	kept.set(path, { node: copy, scrolls });
}

/** To call once a navigation is on screen. */
export function screenLanded(): void {
	landing?.();
}

function previousPath(): string | null {
	const entries = navigation.entries();
	let from = (navigation.currentEntry?.index ?? 0) - 1;
	while (from >= 0 && entries[from].url === location.href) from -= 1;
	const url = entries[from]?.url;
	return url === undefined || url === null ? null : new URL(url).pathname;
}

function uncover(node: HTMLElement): HTMLElement | null {
	const path = previousPath();
	const last = path === null ? undefined : kept.get(path);
	if (last === undefined) return null;
	const under = last.node.cloneNode(true) as HTMLElement;
	Object.assign(under.style, { position: 'fixed', inset: '0' });
	const dim = document.createElement('div');
	dim.className = 'absolute inset-0 bg-scrim';
	under.append(dim);
	node.before(under);
	const elements = under.querySelectorAll('*');
	for (const [at, top] of last.scrolls) elements[at].scrollTop = top;
	Object.assign(node.style, { zIndex: '1', background: 'var(--canvas)' });
	return under;
}

function hold(side: 1 | -1): Held | null {
	const layer = topLayer();
	if (layer instanceof HTMLElement) return { node: layer, under: null, screen: false, side };
	const node = screen();
	if (node === null || !navigation.canGoBack || atSpentGuard()) return null;
	return { node, under: uncover(node), screen: true, side };
}

function follow({ node, screen, side }: Held, progress: number): void {
	node.style.transition = 'none';
	if (screen) {
		node.style.transform = `translateX(${side * progress * 24}px) scale(${1 - progress * 0.1})`;
		node.style.borderRadius = `${Math.min(1, progress * 4) * 24}px`;
	} else {
		node.style.transformOrigin = 'bottom';
		node.style.transform = `translateY(${progress * 8}%) scale(${1 - progress * 0.08})`;
	}
}

function reset({ node, under }: Held): void {
	under?.remove();
	for (const property of [
		'transform',
		'transform-origin',
		'transition',
		'border-radius',
		'z-index',
		'background'
	]) {
		node.style.removeProperty(property);
	}
}

/** Back to rest, or into whatever closing it does from where the finger left it. */
function release(was: Held): void {
	was.node.style.transition = EASED;
	was.node.style.removeProperty('transform');
	was.node.style.removeProperty('border-radius');
	setTimeout(() => {
		if (held?.node !== was.node) reset(was);
	}, 300);
}

/** A screen already under the finger goes on out of sight, then the history follows. */
function leave(was: Held, back: () => void): void {
	was.node.style.transition = EASED;
	was.node.style.transform = 'translateX(100%)';
	leaving = true;
	const done = (): void => {
		leaving = false;
		landing = null;
		skipMove.next = false;
		reset(was);
	};
	setTimeout(() => {
		skipMove.next = true;
		landing = done;
		back();
		setTimeout(function check() {
			if (landing !== done) return;
			if (navigating.to === null) done();
			else setTimeout(check, 100);
		}, 100);
	}, 200);
}

/** The phone app's Back: it closes or leaves as a browser's does, and on Android 14 what will go follows the finger. */
export function followAppBack(): () => void {
	const modules = Promise.all([import('@capacitor/app'), import('@capacitor/core')]);
	const listening = modules.then(async ([{ App }, { Capacitor }]) => {
		const back = (canGoBack: boolean): void => {
			if (canGoBack && !atSpentGuard()) history.back();
			// Not exitApp: the process, and with it what is typed, stays.
			else void App.minimizeApp();
		};
		const gesture = ({ phase, progress = 0, swipeEdge }: EdgeGestureListenerEvent): void => {
			if (phase === 'start') {
				if (held !== null) reset(held);
				held =
					leaving || matchMedia('(prefers-reduced-motion: reduce)').matches
						? null
						: hold(swipeEdge === 'right' ? -1 : 1);
			} else if (phase === 'progress') {
				if (held !== null) follow(held, progress);
			} else {
				const was = held;
				held = null;
				if (phase === 'cancel') {
					if (was !== null) release(was);
					return;
				}
				// A chart closes into the figure it opened from, its own move.
				if (was?.screen && was.node.dataset.screen !== 'chart') {
					leave(was, () => back(true));
					return;
				}
				if (was !== null) release(was);
				back(navigation.canGoBack);
			}
		};
		const handles = await Promise.all([
			App.addListener('backButton', ({ canGoBack }: BackButtonListenerEvent) => back(canGoBack)),
			App.addListener('edgeGesture', gesture)
		]);
		// Android only, and a refusal there still leaves plain Back.
		if (Capacitor.isNativePlatform()) {
			await App.toggleEdgeGestureHandler({ enabled: true }).catch(console.warn);
		}
		return handles;
	});
	return () => void listening.then((handles) => handles.forEach((handle) => void handle.remove()));
}
