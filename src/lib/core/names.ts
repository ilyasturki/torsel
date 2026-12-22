export function sameName(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function folded(name: string): string {
	// Latin and Greek accents only: the marks of other scripts spell different words.
	return name
		.trim()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.normalize('NFC')
		.toLowerCase();
}

/** The one of `taken` that `name` stands for: as spelled first, then whatever its case or accents; none when accents alone tell several apart. */
export function matchName(taken: readonly string[], name: string): string | undefined {
	const spelled =
		taken.find((other) => other === name) ?? taken.find((other) => sameName(other, name));
	if (spelled !== undefined) return spelled;
	const alike = taken.filter((other) => folded(other) === folded(name));
	return alike.every((other) => sameName(other, alike[0])) ? alike[0] : undefined;
}

// Between two letters a hyphen or a space may be left out; between digits it tells numbers apart.
const squeezed = (name: string): string =>
	folded(name)
		.replace(/(?<=\p{L})[\s\p{Pd}]+(?=\p{L})/gu, '')
		.replace(/[\s\p{Pd}]+/gu, ' ');

/** `matchName` for a choice, which also stands for one written with other hyphens or spacing. */
export function matchChoice(taken: readonly string[], name: string): string | undefined {
	const matched = matchName(taken, name);
	if (matched !== undefined) return matched;
	const alike = taken.filter((other) => squeezed(other) === squeezed(name));
	return alike.every((other) => sameName(other, alike[0])) ? alike[0] : undefined;
}

/** Those of `taken` that `name` differs from by case or accents only. */
export function lookalikes(taken: readonly string[], name: string): string[] {
	return taken.filter((other) => other !== name && folded(other) === folded(name));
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
