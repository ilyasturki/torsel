import { and, eq } from 'drizzle-orm';

import { imagesIn } from '../../core/images.ts';
import type { Rec } from '../../core/model.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { blobs, records } from '../db/schema.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// Undoing an image's removal from its cell finds the bytes for this long.
export const KEPT_UNNAMED_MS = 30 * DAY_MS;

const key = (baseId: string, id: string): string => `${baseId}/${id}`;

/** The images any row names, deleted ones included: a deleted row or table comes back with its photos. */
function namedImages(rows: Rec[]): Set<string> {
	const named = new Set<string>();
	for (const rec of rows) {
		if (rec.kind !== 'row') continue;
		for (const ref of imagesIn(rec)) {
			named.add(key(rec.base, ref.id));
		}
	}
	return named;
}

/** Deletes each image no row has named for 30 days; returns how many went. */
export function sweepImages(db: Database, now: Date = new Date()): number {
	const users = db.selectDistinct({ userId: blobs.userId }).from(blobs).all();
	let deleted = 0;
	for (const { userId } of users) {
		const named = namedImages(
			db
				.select({ record: records.record })
				.from(records)
				.where(eq(records.userId, userId))
				.all()
				.map((row) => row.record)
		);
		const stored = db
			.select({ baseId: blobs.baseId, id: blobs.id, unnamedSince: blobs.unnamedSince })
			.from(blobs)
			.where(eq(blobs.userId, userId))
			.all();
		db.transaction((tx) => {
			for (const blob of stored) {
				const at = and(
					eq(blobs.userId, userId),
					eq(blobs.baseId, blob.baseId),
					eq(blobs.id, blob.id)
				);
				if (named.has(key(blob.baseId, blob.id))) {
					if (blob.unnamedSince !== null) {
						tx.update(blobs).set({ unnamedSince: null }).where(at).run();
					}
				} else if (blob.unnamedSince === null) {
					tx.update(blobs).set({ unnamedSince: now }).where(at).run();
				} else if (now.getTime() - blob.unnamedSince.getTime() >= KEPT_UNNAMED_MS) {
					tx.delete(blobs).where(at).run();
					deleted += 1;
				}
			}
		}, WRITER);
	}
	return deleted;
}
