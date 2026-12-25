const files = import.meta.glob<string>('./fridge/*.webp', { eager: true, import: 'default' });

export function picture(name: string): string {
	return files[`./fridge/fridge-${name}.webp`] ?? '';
}

export const PHONE = '(max-aspect-ratio: 4/5)';
export const DARK = '(prefers-color-scheme: dark)';
