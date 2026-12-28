import type { Attachment } from 'svelte/attachments';

import { tick } from '#lib/client/haptics.ts';
import { common } from '#lib/i18n/common.ts';

// Past a third of the row or this many px, or this fast in px/ms, a released swipe deletes.
const FAR = 128;
const FLING = 0.5;
const SLOP = 8;

/** A row a finger drags to the left is removed once past its threshold. */
export function swiped(remove: (() => void) | undefined): Attachment<HTMLElement> {
	return (row) => {
		if (remove === undefined) return;
		let start: { x: number; y: number; at: number } | null = null;
		let by = 0;
		let past = false;

		function rest(): void {
			start = null;
			by = 0;
			past = false;
			delete row.dataset.swiped;
			for (const property of ['transition', 'translate', '--swiped'])
				row.style.removeProperty(property);
		}

		function down(event: TouchEvent): void {
			rest();
			if (event.touches.length !== 1) return;
			const [touch] = event.touches;
			start = { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
		}

		function move(event: TouchEvent): void {
			if (start === null) return;
			const [touch] = event.touches;
			const dx = touch.clientX - start.x;
			const dy = Math.abs(touch.clientY - start.y);
			if (row.dataset.swiped === undefined) {
				if (!event.cancelable || dy > SLOP || dx > SLOP) return rest();
				if (dx > -SLOP || dy > -dx) return;
				row.dataset.swiped = common.delete;
				row.style.transition = 'none';
			}
			event.preventDefault();
			by = Math.min(0, dx);
			const far = -by > Math.min(FAR, row.offsetWidth / 3);
			if (far && !past) tick();
			past = far;
			row.style.translate = `${by}px 0`;
			row.style.setProperty('--swiped', `${-by}px`);
		}

		function up(event: TouchEvent): void {
			if (start === null || row.dataset.swiped === undefined) return rest();
			const flung = -by > SLOP * 6 && -by / Math.max(1, event.timeStamp - start.at) > FLING;
			const gone = past || flung;
			if (flung && !past) tick();
			rest();
			// The tap that would follow the finger off the row.
			const swallow = (click: Event): void => click.stopPropagation();
			addEventListener('click', swallow, { capture: true });
			setTimeout(() => removeEventListener('click', swallow, { capture: true }), 50);
			if (gone) remove?.();
		}

		row.style.touchAction = 'pan-y';
		row.addEventListener('touchstart', down, { passive: true });
		row.addEventListener('touchmove', move, { passive: false });
		row.addEventListener('touchend', up);
		row.addEventListener('touchcancel', rest);
		return () => {
			rest();
			row.style.removeProperty('touch-action');
			row.removeEventListener('touchstart', down);
			row.removeEventListener('touchmove', move);
			row.removeEventListener('touchend', up);
			row.removeEventListener('touchcancel', rest);
		};
	};
}

// Past this many px, or this fast in px/ms, a toast let go is thrown away.
const THROWN = 90;
const THROW = 0.4;

/** What a finger throws off to either side, or downwards. */
export function thrown(gone: () => void): Attachment<HTMLElement> {
	return (node) => {
		let start: { x: number; y: number; at: number } | null = null;
		let x = 0;
		let y = 0;

		function rest(): void {
			start = null;
			x = 0;
			y = 0;
			node.style.removeProperty('translate');
			node.style.removeProperty('opacity');
		}

		function down(event: TouchEvent): void {
			rest();
			if (event.touches.length !== 1 || (event.target as Element).closest('a, button')) return;
			const [touch] = event.touches;
			start = { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
		}

		function move(event: TouchEvent): void {
			if (start === null) return;
			const [touch] = event.touches;
			const dx = touch.clientX - start.x;
			const dy = Math.max(0, touch.clientY - start.y);
			x = dy > Math.abs(dx) ? 0 : dx;
			y = x === 0 ? dy : 0;
			node.style.translate = `${x}px ${y}px`;
			node.style.opacity = String(1 - Math.min(0.7, Math.abs(x + y) / 260));
		}

		function up(event: TouchEvent): void {
			if (start === null) return;
			const by = Math.abs(x + y);
			const away = by > THROWN || (by > 16 && by / Math.max(1, event.timeStamp - start.at) > THROW);
			const from = { translate: `${x}px ${y}px`, opacity: node.style.opacity || '1' };
			const off = x === 0 ? '0px 140px' : `${Math.sign(x) * 420}px 0px`;
			rest();
			const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
			const animation = node.animate(
				[from, away ? { translate: off, opacity: 0 } : { translate: '0px 0px', opacity: 1 }],
				away
					? { duration: still ? 0 : 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
					: { duration: still ? 0 : 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
			);
			if (!away) return;
			animation.onfinish = () => {
				node.dataset.thrown = '';
				gone();
			};
		}

		node.addEventListener('touchstart', down, { passive: true });
		node.addEventListener('touchmove', move, { passive: true });
		node.addEventListener('touchend', up);
		node.addEventListener('touchcancel', rest);
		return () => {
			node.removeEventListener('touchstart', down);
			node.removeEventListener('touchmove', move);
			node.removeEventListener('touchend', up);
			node.removeEventListener('touchcancel', rest);
		};
	};
}
