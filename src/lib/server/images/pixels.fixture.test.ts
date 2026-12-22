import { crc32, deflateSync } from 'node:zlib';

export function chunk(type: string, data: Buffer): Buffer {
	const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc32(body), body.length + 4);
	return out;
}

/** A real RGB PNG, black unless `pixel` says otherwise, with `extra` chunks ahead of its pixels. */
export function png(
	w: number,
	h: number,
	pixel: (x: number, y: number) => [number, number, number] = () => [0, 0, 0],
	extra: Buffer[] = []
): Buffer {
	const head = Buffer.alloc(13);
	head.writeUInt32BE(w, 0);
	head.writeUInt32BE(h, 4);
	head.set([8, 2], 8);
	const rows = Buffer.alloc(h * (w * 3 + 1));
	for (let y = 0; y < h; y += 1) {
		for (let x = 0; x < w; x += 1) rows.set(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3);
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', head),
		...extra,
		chunk('IDAT', deflateSync(rows)),
		chunk('IEND', Buffer.alloc(0))
	]);
}

/** A TIFF block saying only how the picture is turned. */
export function exif(orientation: number): Buffer {
	const tiff = Buffer.alloc(26);
	tiff.write('MM', 'latin1');
	tiff.writeUInt16BE(42, 2);
	tiff.writeUInt32BE(8, 4);
	tiff.writeUInt16BE(1, 8);
	tiff.writeUInt16BE(0x0112, 10);
	tiff.writeUInt16BE(3, 12);
	tiff.writeUInt32BE(1, 14);
	tiff.writeUInt16BE(orientation, 18);
	return tiff;
}
