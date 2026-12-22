import { parentPort, workerData } from 'node:worker_threads';

import decodeAvif, { init as initAvif } from '@jsquash/avif/decode.js';
import decodeJpeg, { init as initJpegDecoder } from '@jsquash/jpeg/decode.js';
import encodeJpeg, { init as initJpegEncoder } from '@jsquash/jpeg/encode.js';
import decodePng, { init as initPngDecoder } from '@jsquash/png/decode.js';
import encodePng, { init as initPngEncoder } from '@jsquash/png/encode.js';
import resize, { initResize } from '@jsquash/resize';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';
import { GifReader } from 'omggif';

import * as codecs from 'virtual:image-codecs';

import type { ImageJob, ImageReply } from './normalize.ts';
import { orientationOf, webpChunk } from './orientation.ts';
import { withProfile } from './profile.ts';

// The codecs hand pixels over as the browser's ImageData, which Node lacks.
globalThis.ImageData ??= class {
	constructor(
		readonly data: Uint8ClampedArray,
		readonly width: number,
		readonly height: number
	) {}
} as unknown as typeof ImageData;

// Without `locateFile`, Emscripten's glue resolves its `.wasm` against this worker's `data:` address, and throws.
const embedded = (bytes: Buffer<ArrayBuffer>) => ({
	wasmBinary: new Uint8Array(bytes).buffer,
	locateFile: (file: string) => file
});

function chunkHead(name: string, size: number): Buffer {
	const head = Buffer.alloc(8);
	head.write(name, 'latin1');
	head.writeUInt32LE(size, 4);
	return head;
}

// The decoder reads no animation: its first frame is kept, as the app's canvas does.
function still(bytes: Buffer): Buffer {
	const frame = webpChunk(bytes, 'ANMF');
	if (frame === null) return bytes;
	const chunks = frame.subarray(16);
	// An `ALPH` chunk is only read behind a `VP8X` header: its alpha flag, then the frame's size.
	const header =
		chunks.toString('latin1', 0, 4) === 'ALPH'
			? [chunkHead('VP8X', 10), Buffer.from([0x10, 0, 0, 0]), frame.subarray(6, 12)]
			: [];
	const body = Buffer.concat([Buffer.from('WEBP'), ...header, chunks]);
	return Buffer.concat([chunkHead('RIFF', body.length), body]);
}

async function decode(type: ImageJob['type'], bytes: Buffer): Promise<ImageData> {
	const data = new Uint8Array(bytes).buffer;
	if (type === 'image/jpeg') {
		await initJpegDecoder(embedded(codecs.jpegDecoder));
		return decodeJpeg(data);
	}
	if (type === 'image/png') {
		await initPngDecoder(new WebAssembly.Module(codecs.png));
		return decodePng(data);
	}
	if (type === 'image/webp') {
		await initWebp(embedded(codecs.webpDecoder));
		return decodeWebp(new Uint8Array(still(bytes)).buffer);
	}
	if (type === 'image/avif') {
		await initAvif(embedded(codecs.avifDecoder));
		const decoded = await decodeAvif(data);
		if (decoded === null) throw new Error('not an AVIF');
		return decoded;
	}
	const gif = new GifReader(bytes);
	const pixels = new Uint8ClampedArray(gif.width * gif.height * 4);
	gif.decodeAndBlitFrameRGBA(0, pixels);
	return new ImageData(pixels, gif.width, gif.height);
}

function upright(image: ImageData, orientation: number): ImageData {
	if (orientation === 1) return image;
	const { width: w, height: h } = image;
	const turned = orientation >= 5;
	const width = turned ? h : w;
	const height = turned ? w : h;
	const from = new Uint32Array(image.data.buffer, image.data.byteOffset, w * h);
	const to = new Uint32Array(w * h);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const [sx, sy] =
				orientation === 2
					? [w - 1 - x, y]
					: orientation === 3
						? [w - 1 - x, h - 1 - y]
						: orientation === 4
							? [x, h - 1 - y]
							: orientation === 5
								? [y, x]
								: orientation === 6
									? [y, h - 1 - x]
									: orientation === 7
										? [w - 1 - y, h - 1 - x]
										: [w - 1 - y, x];
			to[y * width + x] = from[sy * w + sx];
		}
	}
	return new ImageData(new Uint8ClampedArray(to.buffer), width, height);
}

async function scaled(image: ImageData, side: number): Promise<ImageData> {
	const scale = side / Math.max(image.width, image.height);
	if (scale >= 1) return image;
	await initResize(new WebAssembly.Module(codecs.resize));
	return resize(image, {
		// As a canvas scales, and several times faster.
		linearRGB: false,
		width: Math.max(1, Math.round(image.width * scale)),
		height: Math.max(1, Math.round(image.height * scale))
	});
}

function translucent({ data }: ImageData): boolean {
	for (let at = 3; at < data.length; at += 4) {
		if (data[at] < 255) return true;
	}
	return false;
}

function onWhite(image: ImageData): void {
	const { data } = image;
	for (let at = 0; at < data.length; at += 4) {
		const alpha = data[at + 3] / 255;
		for (let channel = at; channel < at + 3; channel += 1) {
			data[channel] = data[channel] * alpha + 255 * (1 - alpha);
		}
		data[at + 3] = 255;
	}
}

async function run(job: ImageJob): Promise<Extract<ImageReply, { ok: true }>> {
	const bytes = Buffer.from(job.bytes);
	// The JPEG decoder applies no orientation of its own.
	const image = await scaled(
		upright(await decode(job.type, bytes), orientationOf(bytes)),
		job.side
	);
	// As the app's `prepareImage`: an opaque image reads as well as a JPEG at a fraction of the bytes.
	const png =
		job.as === 'stored' &&
		(job.type === 'image/png' || (job.type !== 'image/jpeg' && translucent(image)));
	let out: ArrayBuffer;
	if (png) {
		await initPngEncoder(new WebAssembly.Module(codecs.png));
		out = await encodePng(image);
	} else {
		onWhite(image);
		await initJpegEncoder(embedded(codecs.jpegEncoder));
		out = await encodeJpeg(image, { quality: 85 });
	}
	return {
		ok: true,
		type: png ? 'image/png' : 'image/jpeg',
		bytes: new Uint8Array(withProfile(Buffer.from(out), bytes)),
		w: image.width,
		h: image.height
	};
}

run(workerData as ImageJob).then(
	(reply) => parentPort?.postMessage(reply),
	(error: unknown) => parentPort?.postMessage({ ok: false, error: String(error) })
);
