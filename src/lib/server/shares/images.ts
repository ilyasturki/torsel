import { and, eq, sql } from 'drizzle-orm';

import type { ImageRef } from '../../core/images.ts';
import { imagesIn, imagesOf, imagesValue, isBaseId } from '../../core/images.ts';
import type { Value } from '../../core/model.ts';
import { isSharedBase } from '../../core/shared.ts';
import { blobs, guestImages, records } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';
import type { Grant } from './grants.ts';
import { grantOf, shownIn, within } from './grants.ts';

/** The account and base that hold the images of a base, as that account names them, and the guest who asks. */
export type Home = { userId: string; baseId: string; guest?: string };

const homeOf = (grant: Grant): Required<Home> => ({
	userId: grant.ownerId,
	baseId: grant.home,
	guest: grant.guestId
});

/** Where the account may store images of `base`: the owner's account for a shared one. */
export function storingIn(tx: Executor, userId: string, base: string): Home | null {
	if (!isSharedBase(base)) return isBaseId(base) ? { userId, baseId: base } : null;
	const grant = grantOf(tx, userId, base);
	return grant?.role === 'editor' ? homeOf(grant) : null;
}

/** Whether a row the guest sees shows the image. */
function named(tx: Executor, grant: Grant, id: string): boolean {
	const shown = shownIn(tx, grant);
	return tx
		.select({ record: records.record })
		.from(records)
		.where(and(within(grant), sql`instr(${records.record}, ${id}) > 0`))
		.all()
		.some(({ record }) => {
			const row = record.kind === 'row' ? shown.of(record) : null;
			return row !== null && imagesIn(row).some((image) => image.id === id);
		});
}

/** Where the account may read image `id` of `base`: in a shared one, what a row they see shows or what they brought. */
export function readingFrom(tx: Executor, userId: string, base: string, id: string): Home | null {
	if (!isSharedBase(base)) return isBaseId(base) ? { userId, baseId: base } : null;
	const grant = grantOf(tx, userId, base);
	if (grant === null) return null;
	const home = homeOf(grant);
	return broughtBy(tx, home, id) || named(tx, grant, id) ? home : null;
}

/** Whether the asker may hear that the image is already stored: a guest, only of one they sent whole. */
export function broughtBy(tx: Executor, { userId, baseId, guest }: Home, id: string): boolean {
	return (
		guest === undefined ||
		tx
			.select({ id: guestImages.imageId })
			.from(guestImages)
			.where(
				and(
					eq(guestImages.ownerId, userId),
					eq(guestImages.baseId, baseId),
					eq(guestImages.imageId, id),
					eq(guestImages.guestId, guest)
				)
			)
			.get() !== undefined
	);
}

/** Remembers that the guest holds the image: its bytes came from them, or they took it off a row. */
export function brought(tx: Executor, { userId, baseId, guest }: Home, id: string): void {
	if (guest === undefined) return;
	tx.insert(guestImages)
		.values({ ownerId: userId, baseId, imageId: id, guestId: guest })
		.onConflictDoNothing()
		.run();
}

export function keptFor(tx: Executor, home: Home, ref: ImageRef): ImageRef {
	brought(tx, home, ref.id);
	return ref;
}

/** The images a guest may leave in a cell: naming one of the owner's they were never shown would open it to them. */
export function guestCell(
	tx: Executor,
	grant: Grant,
	value: Value,
	before: Value | undefined
): Value {
	const home = homeOf(grant);
	const held = new Set(imagesOf(before).map((image) => image.id));
	const stored = (id: string): boolean =>
		tx
			.select({ id: blobs.id })
			.from(blobs)
			.where(and(eq(blobs.userId, home.userId), eq(blobs.baseId, home.baseId), eq(blobs.id, id)))
			.get() !== undefined;
	const sent = imagesOf(value);
	const kept = sent.filter(
		({ id }) => held.has(id) || !stored(id) || broughtBy(tx, home, id) || named(tx, grant, id)
	);
	const left = new Set(kept.map((image) => image.id));
	// An undo names again what this write takes away.
	for (const id of held) if (!left.has(id) && stored(id)) brought(tx, home, id);
	return kept.length === sent.length ? value : imagesValue(kept);
}
