let zone = (): string | null => null;

/** Where `now` reads its time zone, on a server that works for people elsewhere. */
export function zoneFrom(source: () => string | null): void {
	zone = source;
}

export function now(): Date {
	return wallClock(zone());
}

/** A Date whose local parts read the wall clock of `zone` at `at`. */
export function wallClock(zone: string | null, at: Date = new Date()): Date {
	if (zone === null) return at;
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: zone,
		hourCycle: 'h23',
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: 'numeric',
		minute: 'numeric',
		second: 'numeric'
	}).formatToParts(at);
	const read = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((part) => part.type === type)?.value);
	return new Date(
		read('year'),
		read('month') - 1,
		read('day'),
		read('hour'),
		read('minute'),
		read('second')
	);
}

export function isZoneName(name: string): boolean {
	// Intl also takes a bare offset such as "+01:00".
	if (!/^[A-Za-z][\w+\-/]{0,63}$/u.test(name)) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: name });
		return true;
	} catch {
		return false;
	}
}
