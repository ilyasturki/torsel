/** Stops what a stored formula runs once its time is up: SQLite only checks the clock between its own steps. */
export const INTERRUPTED = 'interrupted';

export class Interrupted extends Error {
	public constructor() {
		super(INTERRUPTED);
		this.name = 'Interrupted';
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
