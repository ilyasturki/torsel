import type { ImageRef } from '../../core/images.ts';
import type { StoredFile } from '../agent/threads.ts';
import { storageLimit } from '../config.ts';
import type { Database } from '../db/client.ts';
import type { Home } from '../shares/images.ts';
import { keptFor, readingFrom, storingIn } from '../shares/images.ts';
import { IngestFailed, ingestImage, storeImage } from './ingest.ts';
import { imageInfo, readImage } from './store.ts';

/** How the tools turn what the model names (a link, an attached file, a stored image's id) into images of a base. */
export type ImageHost = {
	fromUrl(baseId: string, url: string): Promise<ImageRef>;
	fromFile(baseId: string, ref: string): ImageRef | null;
	fromId(baseId: string, id: string): ImageRef | null;
	read(baseId: string, id: string): { type: string; data: Buffer } | null;
	/** An image of `from` stored in `baseId` too: a moved table keeps its photos where its records are. */
	adopt(baseId: string, from: string, id: string): ImageRef | null;
};

export function imageHost(
	db: Database,
	userId: string,
	files: () => Map<string, StoredFile> = () => new Map()
): ImageHost {
	const storing = (base: string): Home => {
		const home = storingIn(db, userId, base);
		if (home === null) throw new IngestFailed('not-yours');
		return home;
	};
	const read = (baseId: string, id: string) => {
		const home = readingFrom(db, userId, baseId, id);
		return home === null ? null : (readImage(db, home.userId, home.baseId, id) ?? null);
	};
	return {
		async fromUrl(baseId, url) {
			const home = storing(baseId);
			const ref = await ingestImage(db, home.userId, home.baseId, url, { asker: userId });
			return keptFor(db, home, ref);
		},
		fromFile(baseId, ref) {
			const all = files();
			const file = all.get(ref) ?? [...all.values()].find((candidate) => candidate.name === ref);
			if (file === undefined) return null;
			const home = storing(baseId);
			return {
				...keptFor(db, home, storeImage(db, home.userId, home.baseId, file.data, storageLimit())),
				name: file.name
			};
		},
		fromId(baseId, id) {
			const home = readingFrom(db, userId, baseId, id);
			return home === null ? null : (imageInfo(db, home.userId, home.baseId, id) ?? null);
		},
		read,
		adopt(baseId, from, id) {
			const file = read(from, id);
			if (file === null) return null;
			const home = storing(baseId);
			return keptFor(db, home, storeImage(db, home.userId, home.baseId, file.data, storageLimit()));
		}
	};
}
