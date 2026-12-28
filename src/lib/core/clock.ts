// Hybrid logical clock, fixed-width so that string order is causal order.
export type Clock = string;

const WALL_WIDTH = 9;
const COUNT_WIDTH = 4;
const COUNTS = 36 ** COUNT_WIDTH;

/** A full count carries into the time: one digit more would sort before it. */
export function formatClock(at: number, counted: number, node: string): Clock {
	const wall = at + Math.floor(counted / COUNTS);
	const count = counted % COUNTS;
	return `${wall.toString(36).padStart(WALL_WIDTH, '0')}.${count.toString(36).padStart(COUNT_WIDTH, '0')}.${node}`;
}

// The stamp of the examples a device or account starts with: any change of them is later.
export const SEEDED = formatClock(1, 0, 'discover');

export function parseClock(clock: Clock): { wall: number; count: number; node: string } {
	const [wall = '0', count = '0', node = ''] = clock.split('.');

	return { wall: parseInt(wall, 36), count: parseInt(count, 36), node };
}

export function isClock(value: unknown): value is Clock {
	return typeof value === 'string' && /^[0-9a-z]{9}\.[0-9a-z]{4}\.[0-9a-z_-]{1,32}$/u.test(value);
}

// A clock further ahead than this comes from a device set to the wrong time.
export const MAX_AHEAD_MS = 5 * 60_000;

let offset = 0;

/** The server's time, as far as this device knows it: its own clock may be wrong. */
export function wallTime(): number {
	return Date.now() + offset;
}

export function clockOffset(): number {
	return offset;
}

export function setClockOffset(ms: number): void {
	offset = ms;
}

export class Hlc {
	private wall = 0;
	private count = 0;

	public constructor(
		public readonly node: string,
		private readonly now: () => number = wallTime,
		since: Clock = ''
	) {
		if (since !== '') this.adopt(since);
	}

	/** The next clock, later than `after` too: one from the future is passed for this write alone. */
	public tick(after: Clock = ''): Clock {
		if (after !== '') this.observe(after);
		const time = this.now();

		if (time > this.wall) {
			this.wall = time;
			this.count = 0;
		} else {
			this.count += 1;
			this.wall += Math.floor(this.count / COUNTS);
			this.count %= COUNTS;
		}

		const next = this.last();
		if (next > after) return next;
		const { wall, count } = parseClock(after);
		return formatClock(wall, count + 1, this.node);
	}

	public last(): Clock {
		return formatClock(this.wall, this.count, this.node);
	}

	public observe(clock: Clock): void {
		if (parseClock(clock).wall <= this.now() + MAX_AHEAD_MS) this.adopt(clock);
	}

	private adopt(clock: Clock): void {
		const { wall, count } = parseClock(clock);

		if (wall > this.wall || (wall === this.wall && count > this.count)) {
			this.wall = wall;
			this.count = count;
		}
	}
}
