import { jpegSegments } from './orientation.ts';

function jpegProfile(bytes: Buffer): Buffer | null {
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	const parts = [...jpegSegments(bytes)].filter(
		({ marker, data }) => marker === 0xe2 && data.toString('latin1', 0, 12) === 'ICC_PROFILE\0'
	);
	// The first part holds the header, which names the colour space the profile is for.
	const rgb = parts.some(
		({ data }) => data[12] === 1 && data.toString('latin1', 30, 34) === 'RGB '
	);
	return rgb ? Buffer.concat(parts.map(({ whole }) => whole)) : null;
}

function pngProfile(bytes: Buffer): Buffer | null {
	// A grey PNG's profile would not fit the RGB written back.
	if ((bytes[25] & 2) === 0) return null;
	for (let at = 8; at + 12 <= bytes.length;) {
		const end = at + 12 + bytes.readUInt32BE(at);
		if (bytes.toString('latin1', at + 4, at + 8) === 'iCCP') return bytes.subarray(at, end);
		at = end;
	}
	return null;
}

/** `out` with the RGB colour profile of the `source` it was re-encoded from, a JPEG or a PNG like it: its pixels mean nothing else without. */
export function withProfile(out: Buffer, source: Buffer): Buffer {
	const isPng = (bytes: Buffer) => bytes.toString('latin1', 1, 4) === 'PNG';
	const png = isPng(out);
	if (png !== isPng(source)) return out;
	const profile = png ? pngProfile(source) : jpegProfile(source);
	if (profile === null) return out;
	// Right after `IHDR` in a PNG; after the start marker and any JFIF segment in a JPEG.
	const at = png ? 33 : out[3] === 0xe0 ? 4 + out.readUInt16BE(4) : 2;
	return Buffer.concat([out.subarray(0, at), profile, out.subarray(at)]);
}
