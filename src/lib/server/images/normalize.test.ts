import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import decodePng, { init as initPng } from '@jsquash/png/decode.js';
import { beforeAll, describe, expect, it } from 'vitest';

import { Unreadable, normalizeImage, shownImage } from './normalize.ts';
import { chunk, exif, png } from './pixels.fixture.test.ts';
import { sniffImage } from './sniff.ts';

const TOP_LEFT_GREEN = (x: number, y: number): [number, number, number] =>
	x < 10 && y < 10 ? [0, 255, 0] : [255, 0, 0];

// 40×20 with a green top left corner, turned a quarter clockwise by its `irot` box.
const TURNED_AVIF = Buffer.from(
	'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAAXttZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAABnwABAAAAAAAAADkAAgAAAAAB2AABAAAAAAAAABcAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABhdjAxAAAAABVpbmZlAgAAAAACAABhdjAxAAAAAA5waXRtAAAAAAABAAAAumlwcnAAAACTaXBjbwAAAAxhdjFDgQAMAAAAABRpc3BlAAAAAAAAACgAAAAUAAAAEHBpeGkAAAAAAwgICAAAAAlpcm90AwAAAAxhdjFDgQAcAAAAAA5waXhpAAAAAAEIAAAAOGF1eEMAAAAAdXJuOm1wZWc6bXBlZ0I6Y2ljcDpzeXN0ZW1zOmF1eGlsaWFyeTphbHBoYQAAAAAfaXBtYQAAAAAAAAACAAEEgQIDhAACBYUCBoeEAAAAGmlyZWYAAAAAAAAADmF1eGwAAgABAAEAAABYbWRhdBIACgkYFSebRAQ0GhAyKkZR4eGIYeeeeaAAIO/6/G41iAtbklJMvMt4ZgW7J48EcBL8aW+x/kmgwBIACgYYFSebCoAyCxgAKKEAtTuZhqBA',
	'base64'
);
// Two 40×20 frames, opaque then half transparent.
const MOVING_WEBP = [
	'UklGRuIAAABXRUJQVlA4WAoAAAACAAAAJwAAEwAAQU5JTQYAAAD/////AABBTk1GWgAAAAAAAAAAACcAABMAAGQAAAJWUDggQgAAAFADAJ0BKigAFAA+kUaeSyWjoqGlaACwEglnAM7egAAr98NwAP7upj//Ys5bAvH//ucD/ucD/ucD+NsH7b1qgAAAAEFOTUZUAAAAAAAAAAAAJwAAEwAAZAAAAFZQOCA8AAAAtAIAnQEqKAAUAD6RRp5LAlaAAAEglnANAYDzE27wAP71WL//3OB//s4H/+zgfx1/zbkWmWXGJFbX4AAA',
	'UklGRgoBAABXRUJQVlA4WAoAAAASAAAAJwAAEwAAQU5JTQYAAAD/////AABBTk1GbAAAAAAAAAAAACcAABMAAGQAAAJBTFBICgAAAAEHUMCICERE/wNWUDggQgAAAFADAJ0BKigAFAA+kUaeSyWjoqGlaACwEglnAM7egAAr98NwAP7upj//Ys5bAvH//ucD/ucD/ucD+NsH7b1qgAAAAEFOTUZqAAAAAAAAAAAAJwAAEwAAZAAAAkFMUEgKAAAAAQdQwIgIRET/A1ZQOCBAAAAAMAMAnQEqKAAUAD6RRp5LJaOioaVoALASCWcA0BgPMTbvAAD+9Vi//9zgf/7OB//s4H8df825FpllxiRW1+AAAA=='
].map((base) => Buffer.from(base, 'base64'));

/** A profile's header as far as the colour space it names. */
function profile(space: string): Buffer {
	const header = Buffer.alloc(128);
	header.write(space, 16, 'latin1');
	return header;
}

async function jpegOf(bytes: Buffer): Promise<Buffer> {
	return (await shownImage(bytes, Number.MAX_SAFE_INTEGER)).data;
}

/** A JPEG turned by its EXIF, carrying a place it was taken. */
function tagged(jpeg: Buffer, orientation: number): Buffer {
	const payload = Buffer.concat([
		Buffer.from('Exif\0\0', 'latin1'),
		exif(orientation),
		Buffer.from('GPS 48.8566N', 'latin1')
	]);
	const head = Buffer.from([0xff, 0xe1, 0, 0]);
	head.writeUInt16BE(payload.length + 2, 2);
	return Buffer.concat([jpeg.subarray(0, 2), head, payload, jpeg.subarray(2)]);
}

// Each image is decoded in a worker of its own, which a loaded machine starts slowly.
describe('normalizeImage', { timeout: 60_000 }, () => {
	beforeAll(async () => {
		globalThis.ImageData ??= class {
			constructor(
				readonly data: Uint8ClampedArray,
				readonly width: number,
				readonly height: number
			) {}
		} as unknown as typeof ImageData;
		const wasm = fileURLToPath(import.meta.resolve('@jsquash/png/codec/pkg/squoosh_png_bg.wasm'));
		await initPng({ module: await WebAssembly.compile(readFileSync(wasm)) });
	});

	it('brings a large photo down to 2048 px on its longest side', async () => {
		const out = await normalizeImage(png(3000, 1500));
		expect(sniffImage(out)).toEqual({ type: 'image/png', w: 2048, h: 1024 });
	});

	it('turns a JPEG upright, sizes it as seen and drops its metadata', async () => {
		const sideways = tagged(await jpegOf(png(40, 20, TOP_LEFT_GREEN)), 6);
		const out = await normalizeImage(sideways);
		expect(sniffImage(out)).toEqual({ type: 'image/jpeg', w: 20, h: 40 });
		expect(out.includes('Exif')).toBe(false);
		expect(out.includes('48.8566')).toBe(false);
	});

	it('turns a PNG the way its eXIf says', async () => {
		const given = png(40, 20, TOP_LEFT_GREEN, [chunk('eXIf', exif(6))]);
		const out = await normalizeImage(given);
		const { data, width, height } = await decodePng(new Uint8Array(out).buffer);
		expect([width, height]).toEqual([20, 40]);
		// A quarter turn clockwise: the top left corner ends at the top right.
		expect([...data.subarray((width - 1) * 4, width * 4)]).toEqual([0, 255, 0, 255]);
		expect([...data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
		expect(out.includes('eXIf')).toBe(false);
	});

	it('turns an AVIF the way its boxes say', async () => {
		const out = await normalizeImage(TURNED_AVIF);
		expect(sniffImage(out)).toEqual({ type: 'image/jpeg', w: 20, h: 40 });
	});

	it('keeps the first frame of an animated WebP, with or without alpha', async () => {
		const [opaque, translucent] = await Promise.all(MOVING_WEBP.map(normalizeImage));
		expect(sniffImage(opaque)).toEqual({ type: 'image/jpeg', w: 40, h: 20 });
		expect(sniffImage(translucent)).toEqual({ type: 'image/png', w: 40, h: 20 });
	});

	it('keeps the RGB colour profile of a JPEG or a PNG, and no other', async () => {
		const icc = (space: string) =>
			chunk(
				'iCCP',
				Buffer.concat([Buffer.from('TEST\0\0', 'latin1'), deflateSync(profile(space))])
			);
		const kept = await normalizeImage(png(40, 20, undefined, [icc('RGB ')]));
		expect(kept.includes(icc('RGB '))).toBe(true);
		await expect(decodePng(new Uint8Array(kept).buffer)).resolves.toMatchObject({ width: 40 });

		const segment = (space: string) => {
			const payload = Buffer.concat([
				Buffer.from('ICC_PROFILE\0\x01\x01', 'latin1'),
				profile(space)
			]);
			const head = Buffer.from([0xff, 0xe2, 0, 0]);
			head.writeUInt16BE(payload.length + 2, 2);
			return Buffer.concat([head, payload]);
		};
		const plain = await jpegOf(png(40, 20));
		const given = (space: string) =>
			Buffer.concat([plain.subarray(0, 2), segment(space), plain.subarray(2)]);
		const out = await normalizeImage(given('RGB '));
		expect(out.includes(segment('RGB '))).toBe(true);
		expect(sniffImage(out)).toEqual({ type: 'image/jpeg', w: 40, h: 20 });
		expect((await normalizeImage(given('CMYK'))).includes('ICC_PROFILE')).toBe(false);
	});

	it('leaves a GIF as it is, so it still moves', async () => {
		const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
		expect(await normalizeImage(gif)).toEqual(gif);
	});

	it('refuses bytes that only look like an image, and a bomb before decoding it', async () => {
		const header = png(342, 513).subarray(0, 33);
		await expect(normalizeImage(header)).rejects.toThrow(Unreadable);
		const bomb = Buffer.from(header);
		bomb.writeUInt32BE(20_000, 16);
		bomb.writeUInt32BE(20_000, 20);
		await expect(normalizeImage(bomb)).rejects.toMatchObject({ problem: 'too-many-pixels' });
	});
});

describe('shownImage', { timeout: 60_000 }, () => {
	it('fits a heavy photo, or a GIF, under the size a tool can hand back', async () => {
		const noise = randomBytes(1500 * 1500);
		const heavy = png(1500, 1500, (x, y) => {
			const n = noise[y * 1500 + x];
			return [n, noise[x * 1500 + y], 255 - n];
		});
		const shown = await shownImage(heavy, 500_000);
		expect(shown.type).toBe('image/jpeg');
		expect(shown.data.length).toBeLessThanOrEqual(500_000);
		const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
		expect(sniffImage((await shownImage(gif, 10_000)).data)?.type).toBe('image/jpeg');
	});
});
