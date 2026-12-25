// South, west, north, east of the lands the French state's address base and company register cover.
const FRANCE = [
	[41.2, -5.3, 51.2, 9.7],
	[14.3, -61.9, 18.2, -60.7],
	[2, -54.7, 5.9, -51.5],
	[-21.5, 55.1, -20.7, 55.9],
	[-13.1, 44.9, -12.5, 45.4]
];

export function inFrance(lat: number, lon: number): boolean {
	return FRANCE.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e);
}

export const REACH_KM = 50;

export function km([lat, lon]: [number, number], [toLat, toLon]: [number, number]): number {
	const east = (toLon - lon) * Math.cos((lat * Math.PI) / 180);
	return Math.hypot(toLat - lat, east) * 111;
}
