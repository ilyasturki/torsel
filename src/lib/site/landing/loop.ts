const BEAT = {
	push: 400,
	type: [200, 700],
	change: 2500,
	clear: 150,
	move: 450,
	print: 600,
	answer: 350,
	next: 6000
} as const;
const EASE = 'cubic-bezier(.45, 0, .15, 1)';
const SWEEP = 240;

export interface Stage {
	count: number;
	/** A sheet made anew for example `i`, in place of the others when `alone`. */
	turn: (i: number, alone: boolean) => HTMLElement;
	drop: (turn: Element) => void;
}

interface Box {
	l: number;
	t: number;
	r: number;
	w: number;
	h: number;
	cx: number;
	cy: number;
}

function place(el: Element, inside: Element): Box {
	const a = el.getBoundingClientRect();
	const b = inside.getBoundingClientRect();
	return {
		l: a.left - b.left,
		t: a.top - b.top,
		r: a.right - b.left,
		w: a.width,
		h: a.height,
		cx: (a.left + a.right) / 2 - b.left,
		cy: (a.top + a.bottom) / 2 - b.top
	};
}

// The same shape as `.w > .ink-ring` in the stylesheet.
function around(box: { cx: number; cy: number; w: number }, text: Element): Keyframe {
	const size = parseFloat(getComputedStyle(text).fontSize);
	const w = box.w * 1.12 + size * 0.75;
	const h = size * 1.5;
	return {
		left: `${box.cx - w / 2}px`,
		top: `${box.cy - h / 2}px`,
		width: `${w}px`,
		height: `${h}px`
	};
}

const wipe = (l: number, r: number): string => `inset(-40% ${r}px -40% ${l}px)`;

const one = <T extends Element = HTMLElement>(inside: Element, selector: string): T =>
	inside.querySelector(selector) as T;
const all = (inside: Element, selector: string): HTMLElement[] => [
	...inside.querySelectorAll<HTMLElement>(selector)
];

/** Plays the examples one after the other: the note slides in, its words travel to the table. */
export function loop(scene: HTMLElement, stage: Stage): { destroy: () => void } {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return { destroy: () => undefined };

	const frame = one(scene, '.landing-sheet');
	const field = one(scene, '.landing-ask');
	let held: Animation[] = [];
	let away = false;
	let beat: Animation | undefined;
	let over = false;

	const animate = (
		el: Element,
		frames: Keyframe[],
		delay: number,
		duration: number,
		easing: string = EASE
	): Animation => el.animate(frames, { delay, duration, easing, fill: 'both' });

	function play(i: number, first: boolean): void {
		const old = first ? null : frame.lastElementChild;
		const now = stage.turn(i, first);
		now.dataset.live = '';
		const words = one(field, 'em');
		const answer = one(now, '[data-answer]');
		const asked = one(now, '[data-doubt]');
		const ring = one(now, ':scope > .ink-ring');
		const to = place(answer, now);
		const from = place(asked, now);
		const box = new Map(all(now, '.w').map((el) => [el, place(el, now)]));
		const wide = now.offsetWidth;
		if (old) {
			const off = animate(
				old,
				[{ transform: 'none' }, { transform: 'translateY(-100%)' }],
				0,
				BEAT.push
			);
			off.finished.then(
				() => stage.drop(old),
				() => undefined
			);
			animate(now, [{ transform: 'translateY(100%)' }, { transform: 'none' }], 0, BEAT.push);
			const steps = `steps(${words.textContent?.length ?? 1})`;
			animate(
				words,
				[{ clipPath: 'inset(-30% 100% -30% 0)' }, { clipPath: 'inset(-30% 0% -30% 0)' }],
				...BEAT.type,
				steps
			);
			const caret = words.parentElement?.appendChild(document.createElement('i'));
			if (caret) {
				const run = animate(
					caret,
					[{ transform: 'none' }, { transform: `translateX(${words.offsetWidth}px)` }],
					...BEAT.type,
					steps
				);
				run.finished.then(
					() => caret.remove(),
					() => undefined
				);
			}
		}

		// What has no place in the table goes, the written words then travel together, so none crosses another, and are typed left to right.
		const go = BEAT.change + BEAT.clear;
		const print = go + BEAT.move;
		const each = BEAT.print - SWEEP;
		const when = (x: number): number => print + Math.max(0, Math.min(1, x / wide)) * SWEEP;
		const last = print + BEAT.print - 200;
		const made = new Map(all(now, '.landing-made [data-k]').map((el) => [el.dataset.k, el]));
		const gone = (el: Element, b: Box, at: number, long: number) =>
			animate(
				el,
				[{ clipPath: wipe(-8, -8) }, { clipPath: wipe(b.w + 8, -8) }],
				at,
				long,
				'linear'
			);
		const comes = (el: Element, b: Box, at: number, long: number) =>
			animate(
				el,
				[{ clipPath: wipe(-8, b.w + 8) }, { clipPath: wipe(-8, -8) }],
				at,
				long,
				'linear'
			);

		for (const el of all(now, '.landing-note [data-k]')) {
			const a = box.get(el) as Box;
			const twin = made.get(el.dataset.k);
			if (!twin) {
				gone(el, a, BEAT.change, BEAT.clear);
				continue;
			}
			const b = box.get(twin) as Box;
			const point = twin.closest('.made-chart') !== null;
			const side = point ? 'center' : getComputedStyle(twin).textAlign;
			const dx =
				side === 'right' || side === 'end'
					? b.r - a.r
					: side === 'center'
						? b.cx - a.cx
						: b.l - a.l;
			animate(
				el,
				[{ transform: 'none' }, { transform: `translate(${dx}px, ${b.cy - a.cy}px)` }],
				go,
				BEAT.move
			);
			// Handwriting and type share one edge: the ink ends where the type has begun.
			const l = Math.min(a.l + dx, b.l) - 8;
			const r = Math.max(a.r + dx, b.r) + 8;
			const at = when(l);
			animate(
				el,
				[
					{ clipPath: wipe(l - a.l - dx, a.r + dx - r) },
					{ clipPath: wipe(r - a.l - dx, a.r + dx - r) }
				],
				at,
				each,
				'linear'
			);
			if (point)
				animate(
					twin,
					[{ transform: 'scale(0)' }, { transform: 'none' }],
					at + each * 0.7,
					each * 0.3
				);
			else
				animate(
					twin,
					[{ clipPath: wipe(l - b.l, b.r - l) }, { clipPath: wipe(l - b.l, b.r - r) }],
					at,
					each,
					'linear'
				);
		}

		const centre = Math.min(wide - from.w * 0.65, Math.max(from.w * 0.65, to.cx));
		const rests = {
			l: centre - from.w * 0.65,
			r: centre + from.w * 0.65,
			t: to.cy - from.h / 2,
			b: to.cy + from.h / 2
		};
		for (const el of all(now, '[data-n]')) {
			const b = box.get(el) as Box;
			const near = b.l < rests.r && b.r > rests.l && b.t < rests.b && b.t + b.h > rests.t;
			comes(el, b, near ? last : when(b.l) + 60, 200);
		}

		const travel = { transform: `translate(${centre - from.cx}px, ${to.cy - from.cy}px)` };
		animate(asked, [{ transform: 'none' }, travel], go, BEAT.move);
		gone(asked, from, print, 180);
		const end = around(to, answer);
		Object.assign(ring.style, end);
		const kept = around({ w: from.w, cx: centre, cy: to.cy }, asked);
		ring.animate([around(from, asked), kept], {
			delay: go,
			duration: BEAT.move,
			easing: EASE,
			fill: 'both'
		});
		ring.animate([kept, end], {
			delay: print + 140,
			duration: 260,
			easing: EASE,
			fill: 'forwards'
		});
		comes(answer, to, last, BEAT.answer);

		animate(
			one(now, '.rules'),
			[{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 0 100%)' }],
			BEAT.change,
			BEAT.clear + 200
		);
		for (const el of all(now, '.strike'))
			animate(
				el,
				[{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 0 100%)' }],
				BEAT.change,
				BEAT.clear,
				'linear'
			);
		for (const el of all(now, '.landing-made td, .made-row'))
			animate(el, [{ borderTopColor: 'transparent' }, {}], when(place(el, now).l), 200, 'linear');
		for (const el of all(now, '.made-chart i'))
			animate(
				el,
				[
					{ clipPath: 'inset(-1em calc(100% + 3em) -1em -3em)' },
					{ clipPath: 'inset(-1em 0 -1em -3em)' }
				],
				print + 300,
				300,
				'linear'
			);
		for (const el of all(now, '[data-line]'))
			animate(
				el,
				[{ clipPath: 'inset(-5% 100% 0 0)' }, { clipPath: 'inset(-5% -2% 0 0)' }],
				print + 150,
				BEAT.print
			);

		beat?.cancel();
		beat = animate(field, [{}, {}], 0, BEAT.next);
		beat.finished.then(
			() => play((i + 1) % stage.count, false),
			() => undefined
		);
		if (away || document.hidden) hold(true);
	}

	const live = (): Animation[] => scene.getAnimations({ subtree: true });
	const hold = (stop: boolean): void => {
		if (stop) {
			const moving = live().filter((run) => run.playState === 'running');
			for (const run of moving) run.pause();
			held.push(...moving);
		} else {
			for (const run of held) if (run.playState === 'paused') run.play();
			held = [];
		}
	};
	const check = (): void => hold(away || document.hidden);
	const seen = new IntersectionObserver(([entry]) => {
		away = !entry.isIntersecting;
		check();
	});
	seen.observe(scene);
	document.addEventListener('visibilitychange', check);

	// Every length is measured: a new width starts the loop again.
	let wide = innerWidth;
	const restart = (): void => {
		for (const run of live()) run.cancel();
		held = [];
		play(0, true);
	};
	const resized = (): void => {
		if (wide === innerWidth || beat === undefined) return;
		wide = innerWidth;
		restart();
	};
	addEventListener('resize', resized);
	// The words are measured where they stand: in their own face, or the travel misses.
	Promise.all([document.fonts.load("1em 'Over the Rainbow'"), document.fonts.ready]).then(
		() => !over && play(0, true),
		() => undefined
	);

	return {
		destroy: () => {
			over = true;
			seen.disconnect();
			document.removeEventListener('visibilitychange', check);
			removeEventListener('resize', resized);
			beat = undefined;
			for (const run of live()) run.cancel();
		}
	};
}
