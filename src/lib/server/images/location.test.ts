import { crc32 } from 'node:zlib';
import { expect, it } from 'vitest';

import { withoutLocation } from './location.ts';

function segment(marker: number, payload: Buffer): Buffer {
	const head = Buffer.from([0xff, marker, 0, 0]);
	head.writeUInt16BE(payload.length + 2, 2);
	return Buffer.concat([head, payload]);
}

/** A little-endian TIFF: an orientation, and a GPS directory holding a latitude. */
function exif(): Buffer {
	const tiff = Buffer.alloc(80);
	tiff.write('II', 0, 'latin1');
	tiff.writeUInt16LE(42, 2);
	tiff.writeUInt32LE(8, 4);
	tiff.writeUInt16LE(2, 8);
	const entry = (at: number, tag: number, type: number, count: number, value: number) => {
		tiff.writeUInt16LE(tag, at);
		tiff.writeUInt16LE(type, at + 2);
		tiff.writeUInt32LE(count, at + 4);
		tiff.writeUInt32LE(value, at + 8);
	};
	entry(10, 0x0112, 3, 1, 6);
	entry(22, 0x8825, 4, 1, 38);
	tiff.writeUInt16LE(1, 38);
	entry(40, 2, 5, 3, 56);
	tiff.fill(7, 56, 80);
	return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
}

const jpeg = (...segments: Buffer[]) =>
	Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0, 2, 9])]);

it('blanks where a photo was taken and keeps how it is turned', () => {
	const given = jpeg(segment(0xe1, exif()), segment(0xe1, Buffer.from('http://ns.adobe.com/GPS')));

	const out = withoutLocation(given);

	const tiff = out.subarray(12, 92);
	expect(out).toHaveLength(given.length);
	expect(tiff.readUInt16LE(18)).toBe(6);
	expect(tiff.subarray(38, 80).every((byte) => byte === 0)).toBe(true);
	expect(out.includes('adobe')).toBe(false);
	expect(out.subarray(-5)).toEqual(given.subarray(-5));
});

const PNG = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');

function chunk(type: string, data: Buffer): Buffer {
	const out = Buffer.alloc(12 + data.length);
	out.writeUInt32BE(data.length, 0);
	out.write(type, 4, 'latin1');
	data.copy(out, 8);
	out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
	return out;
}

it('blanks the position a PNG or a WebP holds', () => {
	const tiff = exif().subarray(6);
	const latitude = Buffer.alloc(24, 7);
	const xmp = Buffer.from('XML:com.adobe.xmp\0\0\0\0\0GPSLatitude', 'latin1');

	const png = Buffer.concat([PNG, chunk('eXIf', tiff), chunk('iTXt', xmp)]);
	const blanked = withoutLocation(png);
	expect(blanked).toHaveLength(png.length);
	expect(blanked.includes(latitude)).toBe(false);
	expect(blanked.includes('GPSLatitude')).toBe(false);
	expect(blanked.readUInt32BE(8 + 8 + tiff.length)).toBe(
		crc32(blanked.subarray(12, 16 + tiff.length))
	);

	const size = Buffer.alloc(4);
	size.writeUInt32LE(tiff.length);
	const webp = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPEXIF', 'latin1'), size, tiff]);
	expect(withoutLocation(webp).includes(latitude)).toBe(false);
});

it('leaves other images as they are, and empties a segment it cannot read', () => {
	const gif = Buffer.from('GIF89a', 'latin1');
	expect(withoutLocation(gif)).toEqual(gif);

	const broken = exif();
	broken.writeUInt32LE(5000, 10);
	const out = withoutLocation(jpeg(segment(0xe1, broken)));
	expect(out.includes('Exif')).toBe(false);
});
