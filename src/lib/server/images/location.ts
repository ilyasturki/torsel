import { crc32 } from 'node:zlib';

const GPS_IFD = 0x8825;
// Bytes per value of each TIFF type, by type number.
const WIDTHS = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

function blankGps(tiff: Buffer): void {
	const little = tiff.toString('latin1', 0, 2) === 'II';
	const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
	const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
	const entries = (ifd: number) =>
		Array.from({ length: u16(ifd) }, (_, index) => ifd + 2 + index * 12);

	for (const entry of entries(u32(4))) {
		if (u16(entry) !== GPS_IFD) continue;
		const gps = u32(entry + 8);
		for (const item of entries(gps)) {
			const size = (WIDTHS[u16(item + 2)] ?? 0) * u32(item + 4);
			if (size > 4) tiff.fill(0, u32(item + 8), u32(item + 8) + size);
			tiff.fill(0, item, item + 12);
		}
		tiff.fill(0, gps, gps + 2);
	}
}

function blankExif(payload: Buffer): void {
	const tiff = payload.toString('latin1', 0, 6) === 'Exif\0\0' ? payload.subarray(6) : payload;
	try {
		blankGps(tiff);
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		// Offsets past the segment: nothing to trust in it.
		payload.fill(0);
	}
}

function blankJpeg(out: Buffer): void {
	for (let at = 2; at + 4 <= out.length && out[at] === 0xff && out[at + 1] !== 0xda;) {
		// Any number of 0xff may pad a marker.
		if (out[at + 1] === 0xff) {
			at += 1;
			continue;
		}
		const end = at + 2 + out.readUInt16BE(at + 2);
		const payload = out.subarray(at + 4, end);
		if (out[at + 1] === 0xe1) {
			if (payload.toString('latin1', 0, 6) === 'Exif\0\0') blankExif(payload);
			else payload.fill(0);
		}
		at = end;
	}
}

function blankPng(out: Buffer): void {
	for (let at = 8; at + 12 <= out.length;) {
		const end = at + 8 + out.readUInt32BE(at);
		if (end + 4 > out.length) return;
		const type = out.toString('latin1', at + 4, at + 8);
		const data = out.subarray(at + 8, end);
		if (type === 'eXIf') blankExif(data);
		// XMP, and the EXIF that ImageMagick writes as text.
		else if (/^(XML:com\.adobe\.xmp|Raw profile type )/.test(data.toString('latin1', 0, 22))) {
			data.fill(0, data.indexOf(0) + 1);
		}
		out.writeUInt32BE(crc32(out.subarray(at + 4, end)), end);
		at = end + 4;
	}
}

function blankWebp(out: Buffer): void {
	for (let at = 12; at + 8 <= out.length;) {
		const size = out.readUInt32LE(at + 4);
		const type = out.toString('latin1', at, at + 4);
		const data = out.subarray(at + 8, at + 8 + size);
		if (type === 'EXIF') blankExif(data);
		else if (type === 'XMP ') data.fill(0);
		at += 8 + size + (size % 2);
	}
}

/** A JPEG, PNG or WebP with its GPS position and XMP packet blanked in place, as the app's re-encoding drops them; other bytes as given. */
export function withoutLocation(bytes: Buffer): Buffer {
	const out = Buffer.from(bytes);
	if (out[0] === 0xff && out[1] === 0xd8) blankJpeg(out);
	else if (out.toString('latin1', 1, 4) === 'PNG') blankPng(out);
	else if (out.toString('latin1', 8, 12) === 'WEBP') blankWebp(out);
	return out;
}
