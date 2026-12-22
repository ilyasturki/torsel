import { and, eq, sql } from 'drizzle-orm';

import type { ImageRef } from '../../core/images.ts';
import { imagesIn, imagesOf, imagesValue, isBaseId } from '../../core/images.ts';
import type { Value } from '../../core/model.ts';
import { isSharedBase } from '../../core/shared.ts';
import { blobs, guestImages, records } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';
import type { Grant, Shown } from './grants.ts';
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

/** The images of the rows the guest sees, read from the records whose text holds `word`. */
function named(tx: Executor, grant: Grant, shown: Shown, word: string): Set<string> {
	return new Set(
		tx
			.select({ record: records.record })
			.from(records)
			.where(and(within(grant), sql`instr(${records.record}, ${word}) > 0`))
			.all()
			.flatMap(({ record }) => {
				const row = record.kind === 'row' ? shown.of(record) : null;
				return row === null ? [] : imagesIn(row).map((image) => image.id);
			})
	);
}

/** Where the account may read image `id` of `base`: in a shared one, what a row they see shows or what they brought. */
export function readingFrom(tx: Executor, userId: string, base: string, id: string): Home | null {
	if (!isSharedBase(base)) return isBaseId(base) ? { userId, baseId: base } : null;
	const grant = grantOf(tx, userId, base);
	if (grant === null) return null;
	const home = homeOf(grant);
	return broughtBy(tx, home, id) || named(tx, grant, shownIn(tx, grant), id).has(id) ? home : null;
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

/** The images a guest may name in the cells of one transaction: each list is read once, however many cells name them. */
export class GuestImages {
	private readonly home: Required<Home>;
	private stored: Set<string> | undefined;
	private mine: Set<string> | undefined;
	private seen: Set<string> | undefined;

	constructor(
		private readonly tx: Executor,
		private readonly grant: Grant,
		private readonly shown: () => Shown
	) {
		this.home = homeOf(grant);
	}

	private isStored(id: string): boolean {
		const { userId, baseId } = this.home;
		this.stored ??= new Set(
			this.tx
				.select({ id: blobs.id })
				.from(blobs)
				.where(and(eq(blobs.userId, userId), eq(blobs.baseId, baseId)))
				.all()
				.map(({ id: held }) => held)
		);
		return this.stored.has(id);
	}

	private brought(): Set<string> {
		const { userId, baseId, guest } = this.home;
		return (this.mine ??= new Set(
			this.tx
				.select({ id: guestImages.imageId })
				.from(guestImages)
				.where(
					and(
						eq(guestImages.ownerId, userId),
						eq(guestImages.baseId, baseId),
						eq(guestImages.guestId, guest)
					)
				)
				.all()
				.map(({ id }) => id)
		));
	}

	private isSeen(id: string): boolean {
		return (this.seen ??= named(this.tx, this.grant, this.shown(), '"image/')).has(id);
	}

	/** What stays of a cell: naming one of the owner's images they were never shown would open it to them. */
	cell(value: Value, before: Value | undefined): Value {
		const held = new Set(imagesOf(before).map((image) => image.id));
		const kept = imagesOf(value).filter(
			({ id }) => held.has(id) || !this.isStored(id) || this.brought().has(id) || this.isSeen(id)
		);
		const left = new Set(kept.map((image) => image.id));
		// An undo names again what this write takes away.
		for (const id of held) {
			if (left.has(id) || !this.isStored(id) || this.brought().has(id)) continue;
			brought(this.tx, this.home, id);
			this.brought().add(id);
		}
		return imagesValue(kept);
	}
}
