/** Past this many choices a strip shows only the leading ones, and "More". */
export const FEW = 6;
const TOP = 5;

/** The most used choices, then the picked ones outside them: last, so that picking moves no chip. */
export function leading<T extends { name: string; color: string | null }>(
	options: T[],
	used: string[],
	picked: string[]
): (T | { name: string; color: null })[] {
	const byName = new Map(options.map((option) => [option.name, option]));
	const names = [...new Set([...used, ...byName.keys()])].slice(0, TOP);
	names.push(...picked.filter((name) => name !== '' && !names.includes(name)));
	return names.map((name) => byName.get(name) ?? { name, color: null });
}
