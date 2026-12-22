const ORIENTATION = 0x0112;

function fromTiff(tiff: Buffer): number {
	const little = tiff.toString('latin1', 0, 2) === 'II';
	const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
	const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
	const ifd = u32(4);
	for (let index = 0; index < u16(ifd); index += 1) {
		const entry = ifd + 2 + index * 12;
		if (u16(entry) === ORIENTATION) return u16(entry + 8);
	}
	return 1;
}

function fromExif(payload: Buffer): number {
	const tiff = payload.toString('latin1', 0, 6) === 'Exif\0\0' ? payload.subarray(6) : payload;
	try {
		const orientation = fromTiff(tiff);
		return orientation >= 1 && orientation <= 8 ? orientation : 1;
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		return 1;
	}
}

export function* jpegSegments(bytes: Buffer) {
	for (let at = 2; at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda;) {
		// Any number of 0xff may pad a marker.
		if (bytes[at + 1] === 0xff) {
			at += 1;
			continue;
		}
		const end = at + 2 + bytes.readUInt16BE(at + 2);
		yield {
			marker: bytes[at + 1],
			whole: bytes.subarray(at, end),
			data: bytes.subarray(at + 4, end)
		};
		at = end;
	}
}

function jpegExif(bytes: Buffer): Buffer | null {
	for (const { marker, data } of jpegSegments(bytes)) {
		if (marker === 0xe1 && data.toString('latin1', 0, 6) === 'Exif\0\0') return data;
	}
	return null;
}

function pngExif(bytes: Buffer): Buffer | null {
	for (let at = 8; at + 12 <= bytes.length;) {
		const length = bytes.readUInt32BE(at);
		if (bytes.toString('latin1', at + 4, at + 8) === 'eXIf') {
			return bytes.subarray(at + 8, at + 8 + length);
		}
		at += 12 + length;
	}
	return null;
}

export function webpChunk(bytes: Buffer, name: string): Buffer | null {
	for (let at = 12; at + 8 <= bytes.length;) {
		const size = bytes.readUInt32LE(at + 4);
		if (bytes.toString('latin1', at, at + 4) === name) {
			return bytes.subarray(at + 8, at + 8 + size);
		}
		at += 8 + size + (size % 2);
	}
	return null;
}

// An AVIF turns by its `irot` then `imir` boxes, 9 bytes each, which the decoder ignores.
function avifOrientation(bytes: Buffer): number {
	const head = bytes.subarray(0, 64 * 1024);
	const property = (name: string): number | null => {
		const at = head.indexOf(`\0\0\0\t${name}`, 0, 'latin1');
		return at === -1 || at + 8 >= head.length ? null : head[at + 8];
	};
	const turns = (property('irot') ?? 0) & 3;
	const mirror = property('imir');
	if (mirror === null) return [1, 8, 3, 6][turns];
	return (mirror & 1 ? [2, 7, 4, 5] : [4, 5, 2, 7])[turns];
}

/** As EXIF numbers it: 1 when upright or unsaid. */
export function orientationOf(bytes: Buffer): number {
	if (bytes.toString('latin1', 4, 8) === 'ftyp') return avifOrientation(bytes);
	const exif =
		bytes[0] === 0xff && bytes[1] === 0xd8
			? jpegExif(bytes)
			: bytes.toString('latin1', 1, 4) === 'PNG'
				? pngExif(bytes)
				: bytes.toString('latin1', 8, 12) === 'WEBP'
					? webpChunk(bytes, 'EXIF')
					: null;
	return exif === null ? 1 : fromExif(exif);
}
