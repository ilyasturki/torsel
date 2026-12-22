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

/** A JPEG with its GPS position and XMP packet blanked in place, as the app's re-encoding drops them; other bytes as given. */
export function withoutLocation(bytes: Buffer): Buffer {
	const out = Buffer.from(bytes);
	if (out.length < 4 || out[0] !== 0xff || out[1] !== 0xd8) return out;
	for (let at = 2; at + 4 <= out.length && out[at] === 0xff && out[at + 1] !== 0xda;) {
		const end = at + 2 + out.readUInt16BE(at + 2);
		const payload = out.subarray(at + 4, end);
		if (out[at + 1] === 0xe1) {
			if (payload.toString('latin1', 0, 6) === 'Exif\0\0') {
				try {
					blankGps(payload.subarray(6));
				} catch (error) {
					if (!(error instanceof RangeError)) throw error;
					// Offsets past the segment: nothing to trust in it.
					payload.fill(0);
				}
			} else {
				payload.fill(0);
			}
		}
		at = end;
	}
	return out;
}
