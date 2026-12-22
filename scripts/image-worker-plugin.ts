import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { build } from 'rolldown';
import type { Plugin } from 'vite';

const ENTRY = 'src/lib/server/images/worker.ts';
const ID = 'virtual:image-worker';
const CODECS_ID = 'virtual:image-codecs';

const CODECS = {
	avifDecoder: '@jsquash/avif/codec/dec/avif_dec.wasm',
	jpegDecoder: '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm',
	jpegEncoder: '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm',
	png: '@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
	resize: '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm',
	webpDecoder: '@jsquash/webp/codec/dec/webp_dec.wasm'
};

/** The codecs' WebAssembly as bytes inside the bundle: the server ships no file beside its code. */
function embeddedCodecs() {
	const require = createRequire(import.meta.url);
	return {
		name: 'torsel-image-codecs',
		resolveId: (id: string) => (id === CODECS_ID ? `\0${id}` : undefined),
		load(id: string) {
			if (id !== `\0${CODECS_ID}`) return undefined;
			return Object.entries(CODECS)
				.map(([name, path]) => {
					const bytes = readFileSync(require.resolve(path)).toString('base64');
					return `export const ${name} = Buffer.from('${bytes}', 'base64');`;
				})
				.join('\n');
		}
	};
}

/** Serves the image worker, its codecs included, as the text of `virtual:image-worker`. */
export function imageWorker(): Plugin {
	return {
		name: 'torsel-image-worker',
		// Not `define`: vitest hands those to its forks through the environment, which this overflows.
		resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
		async load(id) {
			if (id !== `\0${ID}`) return undefined;
			const { output } = await build({
				input: ENTRY,
				platform: 'node',
				write: false,
				external: [/^node:/u],
				plugins: [embeddedCodecs()],
				output: { format: 'esm', codeSplitting: false }
			});
			return `export default ${JSON.stringify(output[0].code)};`;
		}
	};
}
