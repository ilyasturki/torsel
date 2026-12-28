const files = import.meta.glob<string>('./pictures/*.webp', {
	eager: true,
	import: 'default',
	// Inlined, a small one is written into the page once per place that shows it.
	query: '?no-inline'
});

export function picture(name: string): string {
	return files[`./pictures/${name}.webp`] ?? '';
}

/** `landing.css` lays the page out for a phone at the same width. */
export const PHONE = '(max-width: 700px) and (max-aspect-ratio: 1)';
export const DARK = '(prefers-color-scheme: dark)';
