export function sameName(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function folded(name: string): string {
	return name.trim().normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The one of `taken` that `name` stands for: as spelled first, then whatever its case or accents. */
export function matchName(taken: readonly string[], name: string): string | undefined {
	return (
		taken.find((other) => other === name) ??
		taken.find((other) => sameName(other, name)) ??
		taken.find((other) => folded(other) === folded(name))
	);
}

/** Which of `taken` already holds `name`, leaving out `self`, the record being renamed. */
export function nameTaken<T extends { id: string; name: string }>(
	taken: readonly T[],
	name: string,
	self?: string
): T | undefined {
	return taken.find((other) => other.id !== self && sameName(other.name, name));
}

/** `wanted`, or the first of "wanted (2)", "wanted (3)"… that none of `taken` holds. */
export function numberedName(taken: readonly string[], wanted: string): string {
	const name = wanted.trim();
	const held = (candidate: string): boolean => taken.some((other) => sameName(other, candidate));
	if (!held(name)) {
		return name;
	}
	let number = 2;
	while (held(`${name} (${number})`)) number += 1;
	return `${name} (${number})`;
}
