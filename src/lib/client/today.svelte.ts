import { on } from 'svelte/events';
import { createSubscriber } from 'svelte/reactivity';

import { todayIso } from '#lib/core/values.ts';

const subscribe = createSubscriber((update) => {
	let timer: ReturnType<typeof setTimeout>;
	const wait = (): void => {
		const now = new Date();
		const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
		timer = setTimeout(turn, midnight.getTime() - now.getTime() + 100);
	};
	function turn(): void {
		clearTimeout(timer);
		update();
		wait();
	}
	wait();
	// A phone asleep over midnight runs its timers late.
	const off = on(document, 'visibilitychange', turn);
	return () => {
		clearTimeout(timer);
		off();
	};
});

/** Today's date, re-read by whatever shows it when the day turns. */
export function currentDay(): string {
	subscribe();
	return todayIso();
}
