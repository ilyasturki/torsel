/** One run at a time; a call during one gets the next, since that answer may predate it. */
export function refetcher(fetch: () => Promise<void>): () => Promise<void> {
	let running: Promise<void> | null = null;
	let queued: Promise<void> | null = null;
	const call = (): Promise<void> => {
		if (running === null) {
			running = fetch().finally(() => (running = null));
			return running;
		}
		queued ??= running.then(() => {
			queued = null;
			return call();
		});
		return queued;
	};
	return call;
}
