import type { TransitionConfig } from 'svelte/transition';

import { cubicIn, cubicOut } from 'svelte/easing';

import { wide } from './media.svelte.ts';

function slide(node: Element, ms: number, y: number, easing: (t: number) => number) {
	const moves = parseFloat(getComputedStyle(node).getPropertyValue('--slow')) > 0;
	return {
		duration: moves ? ms : 0,
		easing,
		css: (t: number, u: number) => `opacity: ${t}; translate: 0 ${u * y}px`
	};
}

/** From above on a computer, from below on a phone. */
export function toastIn(node: Element): TransitionConfig {
	return slide(node, 260, wide.current ? -14 : 24, cubicOut);
}

export function toastOut(node: Element): TransitionConfig {
	const ms = node.hasAttribute('data-thrown') ? 0 : 180;
	return slide(node, ms, wide.current ? -10 : 24, cubicIn);
}
