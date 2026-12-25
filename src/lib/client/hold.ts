import type { Attachment } from 'svelte/attachments';

const HELD_MS = 500;
const SLACK = 8;

// iOS fires no `contextmenu` on a long press, hence the timer.
export function hold(act: (node: HTMLElement) => void): Attachment<HTMLElement> {
	return (node) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Set by a touch press that opened something: its own lift must not also act.
		let held = false;
		let touch = false;
		let from = { x: 0, y: 0 };
		const drop = () => clearTimeout(timer);
		const fire = () => {
			drop();
			held = touch;
			act(node);
		};
		const down = (event: PointerEvent) => {
			held = false;
			touch = event.pointerType !== 'mouse';
			drop();
			if (!touch) return;
			from = { x: event.clientX, y: event.clientY };
			timer = setTimeout(fire, HELD_MS);
		};
		const move = (event: PointerEvent) => {
			if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLACK) drop();
		};
		const menu = (event: Event) => {
			event.preventDefault();
			if (!held) fire();
		};
		// The lift that ends a long press is not a tap.
		const key = () => (held = false);
		const click = (event: Event) => {
			if (!held) return;
			held = false;
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		node.addEventListener('pointerdown', down);
		node.addEventListener('pointermove', move);
		node.addEventListener('pointerup', drop);
		node.addEventListener('pointercancel', drop);
		node.addEventListener('contextmenu', menu);
		node.addEventListener('keydown', key);
		node.addEventListener('click', click, { capture: true });
		return () => {
			drop();
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointermove', move);
			node.removeEventListener('pointerup', drop);
			node.removeEventListener('pointercancel', drop);
			node.removeEventListener('contextmenu', menu);
			node.removeEventListener('keydown', key);
			node.removeEventListener('click', click, { capture: true });
		};
	};
}
