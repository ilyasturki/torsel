import { imagesValue, type ImageRef } from '../core/images.ts';
import names from '../i18n/names.ts';
import { sha256 } from '../client/images.svelte.ts';
import { discoverChanges } from './build.ts';
import type { Lang } from './data.ts';

// Inside this chunk, which the service worker precaches: a `.webp` file of its own would be left out.
const inline = import.meta.glob<string>('./pictures/*.webp', {
	query: '?inline',
	import: 'default',
	eager: true
});

async function picture(path: string, url: string) {
	const binary = atob(url.slice(url.indexOf(',') + 1));
	const blob = new Blob([Uint8Array.from(binary, (char) => char.charCodeAt(0))], {
		type: 'image/webp'
	});
	const { width, height } = await createImageBitmap(blob);
	const ref: ImageRef = {
		id: await sha256(blob),
		type: 'image/webp',
		w: width,
		h: height,
		size: blob.size
	};
	return { file: path.slice(path.lastIndexOf('/') + 1, -'.webp'.length), ref, blob };
}

/** The records of a new device or account, and the photos they show. */
export async function starter(lang: Lang) {
	const images = await Promise.all(
		Object.entries(inline).map(([path, url]) => picture(path, url))
	);
	const pictures = Object.fromEntries(images.map(({ file, ref }) => [file, imagesValue([ref])]));
	return { changes: discoverChanges(lang, names[lang], pictures), images };
}
