/**
 * A table opens from its line on the home and goes back into it. One of the two screens is the live
 * one, the other a still copy, and both directions play the same frames.
 */

const DURATION = 340;
const EASE = 'cubic-bezier(.3,0,.1,1)';
/** The share of the move, at the line's end of it, in which its values give way to the buttons. */
const SWAP = 0.3;

type Move = { table: string; opening: boolean; animations: Animation[]; end: () => void };

let running: Move | null = null;
/** Where the home was left, so that the line is found where it was. */
let homeScroll = 0;

/** Ends the move under way, saying how far it had gone. */
export function haltMove(): { table: string; opening: boolean; at: number } | null {
	if (running === null) return null;
	const { table, opening, animations } = running;
	const at = Number(animations[0]?.currentTime ?? DURATION);
	running.end();
	// Played backwards, its clock runs from the end.
	return { table, opening, at };
}

/** Called before the screen changes; what it returns runs once the next one is drawn. */
export function lineMove(
	table: string,
	opening: boolean,
	moves: boolean,
	halted: ReturnType<typeof haltMove>
): (() => void) | undefined {
	const screen = document.querySelector<HTMLElement>('[data-screen]');
	const main = screen?.querySelector('main');
	if (!screen || !main) return;
	if (opening) homeScroll = main.scrollTop;
	const left = moves ? copyOf(screen) : null;

	return () => {
		if (!opening) main.scrollTop = homeScroll;
		if (left === null) return;
		const move = play(screen, left, table, opening);
		if (move === null) return;
		if (halted !== null && halted.table === table && halted.opening !== opening) {
			for (const animation of move.animations) animation.currentTime = DURATION - halted.at;
		}
		running = move;
		void Promise.all(move.animations.map((animation) => animation.finished)).then(
			() => move.end(),
			() => undefined
		);
	};
}

/** The screen as it stands, scrolled as it is, to be put back in place once it has gone. */
function copyOf(screen: HTMLElement): () => HTMLElement {
	const scrolled = [...screen.querySelectorAll('*')].map((node) => [
		node.scrollTop,
		node.scrollLeft
	]);
	const copy = screen.cloneNode(true) as HTMLElement;
	const box = screen.getBoundingClientRect();
	return () => {
		copy.inert = true;
		copy.setAttribute('aria-hidden', 'true');
		delete copy.dataset.screen;
		Object.assign(copy.style, {
			position: 'fixed',
			left: `${box.x}px`,
			top: `${box.y}px`,
			width: `${box.width}px`,
			height: `${box.height}px`,
			pointerEvents: 'none'
		});
		screen.after(copy);
		copy.querySelectorAll('*').forEach((node, at) => {
			const [top, side] = scrolled[at] ?? [0, 0];
			if (top) node.scrollTop = top;
			if (side) node.scrollLeft = side;
		});
		return copy;
	};
}

/** The copy answers to none of the names the live screen is found by. */
function unnamed(root: HTMLElement): void {
	for (const node of [root, ...root.querySelectorAll('*')]) {
		for (const name of ['id', 'data-home-row', 'data-table', 'data-testid']) {
			node.removeAttribute(name);
		}
	}
}

function textIn(node: Element): { box: DOMRect; size: number } | null {
	const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
	for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
		if (text.textContent?.trim()) {
			const range = document.createRange();
			range.selectNodeContents(text);
			return {
				box: range.getBoundingClientRect(),
				size: parseFloat(getComputedStyle(text.parentElement ?? node).fontSize)
			};
		}
	}
	return null;
}

function play(
	screen: HTMLElement,
	left: () => HTMLElement,
	table: string,
	opening: boolean
): Move | null {
	const other = left();
	const home = opening ? other : screen;
	const sheet = opening ? screen : other;
	const give = () => {
		other.remove();
		return null;
	};

	const list = home.querySelector('main');
	const row = home.querySelector<HTMLElement>(`[data-table="${table}"]`);
	const header = sheet.querySelector('header');
	const body = sheet.querySelector('main');
	const heading = header?.querySelector('h1');
	const rowName = row?.querySelector('[data-home-name]');
	if (!list || !row || !header || !body || !heading || !rowName) return give();

	const at = row.getBoundingClientRect();
	const room = list.getBoundingClientRect();
	const name = textIn(rowName);
	const title = textIn(heading);
	if (at.top < room.top - 1 || at.bottom > room.bottom + 1 || !name || !title) return give();

	const strip = header.getBoundingClientRect();
	const under = body.getBoundingClientRect();
	const lift = name.box.y + name.box.height / 2 - (title.box.y + title.box.height / 2);
	const top = Math.max(0, at.y - (strip.y + lift));
	const bottom = Math.max(0, strip.height - top - at.height);
	// Measured before the header is moved.
	const buttons = [...header.querySelectorAll('[data-reveal], h1 svg, h1 ~ *')].map(
		(node) => [node, node.getBoundingClientRect().y - strip.y] as const
	);

	const animations: Animation[] = [];
	const move = (node: Element, from: Keyframe, to: Keyframe, share?: number): void => {
		const frames = share ? [from, { ...to, offset: share }, to] : [from, to];
		animations.push(
			node.animate(frames, {
				duration: DURATION,
				easing: share ? 'linear' : EASE,
				direction: opening ? 'normal' : 'reverse',
				fill: 'both'
			})
		);
	};
	const down = (by: number) => ({ transform: `translateY(${by}px)` });
	const rest = { transform: 'none' };

	const values = row.cloneNode(true) as HTMLElement;
	unnamed(values);
	values.removeAttribute('href');
	values.inert = true;
	values.querySelector<HTMLElement>('[data-home-name]')!.style.visibility = 'hidden';
	Object.assign(values.style, {
		position: 'absolute',
		left: `${at.x - strip.x}px`,
		top: `${top}px`,
		width: `${at.width}px`,
		height: `${at.height}px`
	});
	header.append(values);

	move(
		header,
		{
			...down(lift),
			clipPath: `inset(${top}px 0 ${bottom}px 0)`,
			backgroundColor: getComputedStyle(list).backgroundColor
		},
		{
			...rest,
			clipPath: 'inset(0px 0 0px 0)',
			backgroundColor: getComputedStyle(document.body).backgroundColor
		}
	);
	move(
		body,
		{ ...down(at.bottom - under.y - 1), clipPath: 'inset(0 0 100% 0)' },
		{ ...rest, clipPath: 'inset(0 0 0% 0)' }
	);
	for (let node: Element | null = row; node && node !== list; node = node.parentElement) {
		for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
			move(next, rest, down(under.bottom - at.bottom));
		}
	}

	const push = title.box.x - name.box.x;
	heading.style.transformOrigin = `${title.box.x - heading.getBoundingClientRect().x}px 50%`;
	move(
		heading,
		{ transform: `translateX(${-push}px) scale(${name.size / title.size})` },
		{ ...rest }
	);
	for (const node of header.querySelectorAll('[data-push]')) {
		move(node, { transform: `translateX(${-push - 16}px)` }, rest);
	}
	move(values, { clipPath: 'inset(0 0 0% 0)' }, { clipPath: 'inset(0 0 100% 0)' }, SWAP);
	for (const [node, up] of buttons) {
		move(
			node,
			{ clipPath: `inset(${top + at.height - up}px -8px -8px -8px)` },
			{ clipPath: `inset(${-up}px -8px -8px -8px)` },
			SWAP
		);
	}
	for (const node of sheet.querySelectorAll('[data-rise]')) move(node, down(72), rest);

	Object.assign(header.style, {
		zIndex: '3',
		boxShadow: `0 1px ${getComputedStyle(list).borderTopColor}`
	});
	screen.style.zIndex = '1';
	other.style.zIndex = opening ? '0' : '2';
	unnamed(other);

	const done: Move = {
		table,
		opening,
		animations,
		end: () => {
			if (running === done) running = null;
			for (const animation of animations) animation.cancel();
			values.remove();
			other.remove();
			screen.style.zIndex = '';
			header.style.zIndex = header.style.boxShadow = '';
			heading.style.transformOrigin = '';
		}
	};
	return done;
}
