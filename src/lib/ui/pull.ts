import type { Attachment } from 'svelte/attachments';

import { wide } from './media.svelte.ts';

// Past this many px, or this fast in px/ms, a released pull closes the sheet.
const FAR = 160;
const FLING = 0.5;
// Under the browser's own slop, so the pull is claimed before it scrolls or taps.
const SLOP = 8;

/** A phone's sheet follows a finger pulling it down, once nothing under it is scrolled. */
export function pulled(close: () => void): Attachment<HTMLElement> {
	return (sheet) => {
		let start: { x: number; y: number } | null = null;
		let pulling = false;
		let trail: { y: number; at: number }[] = [];

		function scrolled(target: Element): boolean {
			for (let node: Element | null = target; node; node = node.parentElement) {
				if (node.scrollTop > 0) return true;
				if (node === sheet) break;
			}
			return false;
		}

		function rest(): void {
			start = null;
			if (!pulling) return;
			pulling = false;
			sheet.style.removeProperty('transition');
			sheet.style.removeProperty('transform');
		}

		function down(event: TouchEvent): void {
			rest();
			const target = event.target as Element;
			if (wide.current || event.touches.length !== 1 || scrolled(target)) return;
			// A finger in the box being typed in selects its text.
			if (target === document.activeElement && target.matches(':read-write')) return;
			const [touch] = event.touches;
			start = { x: touch.clientX, y: touch.clientY };
			trail = [{ y: touch.clientY, at: event.timeStamp }];
		}

		function move(event: TouchEvent): void {
			if (start === null) return;
			const [touch] = event.touches;
			const dx = Math.abs(touch.clientX - start.x);
			const dy = touch.clientY - start.y;
			if (!pulling) {
				if (!event.cancelable || dy < -SLOP || (dx > SLOP && dx > dy)) return rest();
				if (dy <= 0 || dx > dy) return;
				event.preventDefault();
				if (dy < SLOP) return;
				pulling = true;
				sheet.style.transition = 'none';
			}
			event.preventDefault();
			sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
			trail.push({ y: touch.clientY, at: event.timeStamp });
			while (trail.length > 2 && event.timeStamp - trail[0].at > 100) trail.shift();
		}

		function up(event: TouchEvent): void {
			if (start === null || !pulling) return rest();
			const y = event.changedTouches[0].clientY;
			const dy = y - start.y;
			const speed = (y - trail[0].y) / Math.max(1, event.timeStamp - trail[0].at);
			// Cleared as it closes, so its closing move starts where the finger left it.
			rest();
			// A flick back up keeps it open, however far down it was.
			if (speed > FLING ? dy > SLOP * 3 : dy > FAR && speed > -FLING) close();
		}

		sheet.addEventListener('touchstart', down, { passive: true });
		sheet.addEventListener('touchmove', move, { passive: false });
		sheet.addEventListener('touchend', up);
		sheet.addEventListener('touchcancel', rest);
		return () => {
			sheet.removeEventListener('touchstart', down);
			sheet.removeEventListener('touchmove', move);
			sheet.removeEventListener('touchend', up);
			sheet.removeEventListener('touchcancel', rest);
		};
	};
}
