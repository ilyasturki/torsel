const files = import.meta.glob<string>(['./fridge/*.webp', './pictures/*.webp'], {
	eager: true,
	import: 'default'
});

export function picture(name: string): string {
	return files[`./pictures/${name}.webp`] ?? files[`./fridge/fridge-${name}.webp`] ?? '';
}

/** `landing.css` lays the page out for a phone at the same width. */
export const PHONE = '(max-width: 700px) and (max-aspect-ratio: 1)';
export const DARK = '(prefers-color-scheme: dark)';
