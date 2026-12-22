import { Worker } from 'node:worker_threads';

import source from 'virtual:image-worker';

import type { ImageType } from '../../core/images.ts';
import { MAX_IMAGE_PIXELS } from '../../core/images.ts';
import { sniffImage } from './sniff.ts';

export type ImageJob = {
	type: ImageType;
	bytes: Uint8Array;
	/** The longest side of the result; it is never enlarged. */
	side: number;
	/** `shown` is always a JPEG, translucency laid on white. */
	as: 'stored' | 'shown';
};

export type ImageReply =
	| { ok: true; type: ImageType; bytes: Uint8Array; w: number; h: number }
	| { ok: false; error: string };

export class Unreadable extends Error {
	constructor(readonly problem: 'not-an-image' | 'too-many-pixels') {
		super(problem);
	}
}

// The app's `prepareImage` size.
const LONG_SIDE = 2048;

const DECODE_MS = 30_000;

// One image decoded at a time: 40 megapixels take hundreds of megabytes.
let turn: Promise<unknown> = Promise.resolve();

function inWorker(job: ImageJob): Promise<Extract<ImageReply, { ok: true }>> {
	const done = turn.then(
		() =>
			new Promise<Extract<ImageReply, { ok: true }>>((resolve, reject) => {
				// A worker per image: WebAssembly memory only returns with its thread.
				const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(source)}`), {
					workerData: job
				});
				const timer = setTimeout(() => end(new Unreadable('not-an-image')), DECODE_MS);
				const end = (result: ImageReply | Error) => {
					clearTimeout(timer);
					void worker.terminate();
					if (result instanceof Error) reject(result);
					else if (result.ok) resolve(result);
					else reject(new Unreadable('not-an-image'));
				};
				worker.once('message', end);
				worker.once('error', end);
				worker.once('exit', () => end(new Unreadable('not-an-image')));
			})
	);
	turn = done.catch(() => undefined);
	return done;
}

async function converted(bytes: Buffer, side: number, as: ImageJob['as']) {
	const sniffed = sniffImage(bytes);
	if (sniffed === null) throw new Unreadable('not-an-image');
	if (sniffed.w * sniffed.h > MAX_IMAGE_PIXELS) throw new Unreadable('too-many-pixels');
	const reply = await inWorker({ type: sniffed.type, bytes, side, as });
	return { ...reply, bytes: Buffer.from(reply.bytes) };
}

/** A photo as the app stores it: upright, at most 2048 px, no metadata; a GIF stays as is so it still moves. */
export async function normalizeImage(bytes: Buffer): Promise<Buffer> {
	if (sniffImage(bytes)?.type === 'image/gif') return bytes;
	return (await converted(bytes, LONG_SIDE, 'stored')).bytes;
}

/** A JPEG rendition of a stored image within `limit` bytes; a GIF's first frame. */
export async function shownImage(
	bytes: Buffer,
	limit: number
): Promise<{ type: ImageType; data: Buffer }> {
	for (const side of [LONG_SIDE, 1280, 800]) {
		const { type, bytes: data } = await converted(bytes, side, 'shown');
		if (data.length <= limit) return { type, data };
	}
	throw new Unreadable('not-an-image');
}
