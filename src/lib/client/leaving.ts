const flushes = new Set<() => void>();

/** Runs `flush` when the page is hidden or closed, before anything is sent. */
export function beforeLeaving(flush: () => void): () => void {
	flushes.add(flush);
	return () => void flushes.delete(flush);
}

export function watchLeaving(then: () => void = () => undefined): () => void {
	const leave = (): void => {
		for (const flush of flushes) flush();
		then();
	};
	const onvisibility = (): void => {
		if (document.visibilityState === 'hidden') leave();
	};

	window.addEventListener('pagehide', leave);
	document.addEventListener('visibilitychange', onvisibility);
	return () => {
		window.removeEventListener('pagehide', leave);
		document.removeEventListener('visibilitychange', onvisibility);
	};
}
