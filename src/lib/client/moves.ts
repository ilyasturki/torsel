import { onNavigate } from '$app/navigation';

import { app } from './app.svelte.ts';
import { firstView, openingView, tableBySlug, viewBySlug } from './directory.svelte.ts';
import { haltMove, lineMove } from './line-move.ts';
import { wide } from '../ui/media.svelte.ts';

type Place = { params: Record<string, string | undefined> | null; url: URL };

/** How far from the home a screen is, a chart furthest, so that it moves from the rows too. */
function placeOf({ params, url }: Place): { depth: number; chart: boolean } {
	const table = params?.table === undefined ? undefined : tableBySlug(params.table);
	if (table === undefined) return { depth: url.pathname === '/app' ? 0 : 1, chart: false };
	const main = openingView(table);
	const view = params?.view === undefined ? firstView(table) : viewBySlug(table, params.view);
	if (view === main) return { depth: 1, chart: false };
	const chart = view !== undefined && app.ws.view(view)?.type === 'chart';
	return { depth: chart ? 3 : 2, chart };
}

/** The miniature a chart opens from and goes back into. */
function aim(): void {
	const box = document.querySelector('[data-chart-mini]')?.getBoundingClientRect();
	if (box === undefined) return;
	const { style } = document.documentElement;
	style.setProperty('--from-x', `${box.x + box.width / 2}px`);
	style.setProperty('--from-y', `${box.y + box.height / 2}px`);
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
		const was = placeOf(from);
		const is = placeOf(to);
		if (was.depth === is.depth) return;

		// Between the home and a table, the move is its line's.
		if (was.depth + is.depth === 1) {
			const slug = (is.depth === 1 ? to : from).params?.table;
			const table = slug === undefined ? undefined : tableBySlug(slug);
			if (table !== undefined) return lineMove(table, is.depth === 1, !still, halted);
		}

		if (still || typeof document.startViewTransition !== 'function') return;
		const way = is.depth > was.depth ? 'in' : 'out';
		const chart = was.chart !== is.chart && Math.min(was.depth, is.depth) > 0;
		if (!chart && wide.current) return;
		return new Promise((resolve) => {
			const root = document.documentElement;
			const move = `${chart ? 'chart' : 'screen'}-${way}`;
			if (chart && way === 'in') aim();
			root.dataset.move = move;
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
				if (chart && way === 'out') aim();
			});
			transition.ready.catch(() => undefined);
			void transition.finished.finally(() => {
				if (root.dataset.move === move) delete root.dataset.move;
			});
		});
	});
}
