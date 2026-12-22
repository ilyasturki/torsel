/** Stops what a stored formula runs once its time is up: SQLite only checks the clock between its own steps. */
export const INTERRUPTED = 'interrupted';

/** A pattern the native engine takes and the one that can be stopped does not. */
export const PATTERN = 'pattern';

export class Interrupted extends Error {
	public constructor(message = INTERRUPTED) {
		super(message);
		// SQLite passes on a function's error as text, this name in front.
		this.name = '';
	}
}

const STEPS_PER_CHECK = 4096;

let late: () => boolean = () => false;
let steps = 0;

export function watch(check: () => boolean): void {
	late = check;
}

export function check(): void {
	if (late()) throw new Interrupted();
}

export function spend(count = 1): void {
	steps += count;
	if (steps < STEPS_PER_CHECK) return;
	steps = 0;
	check();
}
