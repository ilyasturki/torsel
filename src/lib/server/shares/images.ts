import { and, sql } from 'drizzle-orm';

import { imagesIn, isBaseId } from '../../core/images.ts';
import { isSharedBase } from '../../core/shared.ts';
import type { Database } from '../db/client.ts';
import { records } from '../db/schema.ts';
import { grantOf, shownIn, within } from './grants.ts';

/** The account and base that hold the images of a base, as that account names them. */
export type Home = { userId: string; baseId: string };

/** Where the account may store images of `base`: the owner's account for a shared one. */
export function storingIn(db: Database, userId: string, base: string): Home | null {
	if (!isSharedBase(base)) return isBaseId(base) ? { userId, baseId: base } : null;
	const grant = grantOf(db, userId, base);
	return grant?.role === 'editor' ? { userId: grant.ownerId, baseId: grant.home } : null;
}

/** Where the account may read image `id` of `base`: in a shared one, only what a row they see shows. */
export function readingFrom(db: Database, userId: string, base: string, id: string): Home | null {
	if (!isSharedBase(base)) return isBaseId(base) ? { userId, baseId: base } : null;
	const grant = grantOf(db, userId, base);
	if (grant === null) return null;
	const shown = shownIn(db, grant);
	const named = db
		.select({ record: records.record })
		.from(records)
		.where(and(within(grant), sql`instr(${records.record}, ${id}) > 0`))
		.all()
		.some(({ record }) => {
			const row = record.kind === 'row' ? shown.of(record) : null;
			return row !== null && imagesIn(row).some((image) => image.id === id);
		});
	return named ? { userId: grant.ownerId, baseId: grant.home } : null;
}
