import type { Action } from '../core/events.ts';
import { ApiError, OFFLINE } from './api.ts';
import { refusedOffline } from './events.ts';

export const isOffline = (error: unknown): boolean =>
	error instanceof ApiError && error.status === OFFLINE;

// A server that was down fires no `online` event.
const RETRY_MS = 15_000;

/**
 * What a screen asks on opening, asked again for as long as the network is lost. Returns the stop.
 * `counted` names it where the screen says the network is why it shows nothing.
 */
export function reach<T>(
	ask: () => Promise<T>,
	got: (answer: T) => void,
	lost: (offline: boolean, error: unknown) => void,
	counted?: Action
): () => void {
	let stopped = false;
	let told = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const wait = (): void => {
		clearTimeout(timer);
		window.removeEventListener('online', run);
	};

	function run(): void {
		wait();
		ask().then(
			(answer) => {
				if (!stopped) got(answer);
			},
			(error: unknown) => {
				if (stopped) return;
				if (isOffline(error)) {
					if (counted !== undefined && !told) refusedOffline(counted, error);
					told = true;
					window.addEventListener('online', run);
					timer = setTimeout(run, RETRY_MS);
				}
				lost(isOffline(error), error);
			}
		);
	}

	run();
	return () => {
		stopped = true;
		wait();
	};
}
