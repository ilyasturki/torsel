import { purgeThreads } from './agent/threads.ts';
import { purgeConnectors } from './connectors/store.ts';
import type { Database } from './db/client.ts';
import { sweepImages } from './images/sweep.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const STARTUP_MS = 60_000;

// A restart drops the timer that would have dropped a removed connection.
const SWEEPS = { image: sweepImages, conversation: purgeThreads, connection: purgeConnectors };

let timer: ReturnType<typeof setInterval> | undefined;

/** Once a day, and a minute after start; the timers never keep the process alive. */
export function startSweep(db: Database): void {
	if (timer !== undefined) return;
	const run = (): void => {
		for (const [name, sweep] of Object.entries(SWEEPS)) {
			try {
				const deleted = sweep(db);
				if (deleted > 0) console.info(`${name} sweep: ${deleted} deleted`);
			} catch (error) {
				console.error(`${name} sweep failed:`, error);
			}
		}
	};
	timer = setInterval(run, DAY_MS);
	timer.unref();
	setTimeout(run, STARTUP_MS).unref();
}
