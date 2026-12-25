import type { TransitionConfig } from 'svelte/transition';

import { cubicOut } from 'svelte/easing';

/** The move of `pops`, for a node no bits-ui layer keeps mounted while it closes. */
export function pop(node: Element): TransitionConfig {
	const duration = parseFloat(getComputedStyle(node).getPropertyValue('--mid')) || 0;
	return {
		duration,
		easing: cubicOut,
		css: (t, u) => `opacity: ${t}; translate: 0 ${u * 4}px`
	};
}
