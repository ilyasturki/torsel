import { onNavigate } from '$app/navigation';

import { tableBySlug } from './directory.svelte.ts';
import { haltMove, lineMove } from './line-move.ts';
import { wide } from '../ui/media.svelte.ts';

type Place = { params: Record<string, string | undefined> | null; url: URL };

/** How far from the home a screen is; a table's displays are side by side. */
function depthOf({ params, url }: Place): number {
	if (params?.table !== undefined) return 2;
	return url.pathname === '/app' ? 0 : 1;
}

/** Set by a Back gesture that has already moved the screen. */
export const skipMove = { next: false };

/** A screen one level down comes over the last one, and leaves the way it came. */
export function followMoves(): void {
	onNavigate((navigation) => {
		const halted = haltMove();
		const { from, to } = navigation;
		if (from === null || to === null) return;
		const still =
			skipMove.next ||
			matchMedia('(prefers-reduced-motion: reduce)').matches ||
			// A back gesture the browser already animated.
			(navigation.type === 'popstate' &&
				'event' in navigation &&
				(navigation.event as PopStateEvent).hasUAVisualTransition);
		skipMove.next = false;
		const was = depthOf(from);
		const is = depthOf(to);
		if (was === is) return;

		// Between the home and a table, the move is its line's.
		if (Math.min(was, is) === 0 && Math.max(was, is) === 2) {
			const slug = (is === 2 ? to : from).params?.table;
			const table = slug === undefined ? undefined : tableBySlug(slug);
			if (table !== undefined) return lineMove(table, is === 2, !still, halted);
		}

		if (still || typeof document.startViewTransition !== 'function') return;
		if (wide.current) return;

		return new Promise((resolve) => {
			const root = document.documentElement;
			const move = `screen-${is > was ? 'in' : 'out'}`;
			root.dataset.move = move;
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			transition.ready.catch(() => undefined);
			void transition.finished.finally(() => {
				if (root.dataset.move === move) delete root.dataset.move;
			});
		});
	});
}
