import type { Rec } from './model.ts';

/** What a device has seen of the server's writes; `mark` names the history they belong to. */
export type Cursor = { watermark: number; mark?: string };

/** `now` is the device's time as it asks; left out, its clock isn't checked. */
export type SyncRequest = Cursor & { push: Rec[]; now?: number };

/** As it arrives: each pushed item is checked on its own. */
export type RawSyncRequest = Omit<SyncRequest, 'push'> & { push: unknown[] };

// Past this a device's clock is off, not its network slow, and its unsent edits are dated wrong.
export const MAX_SKEW_MS = 60_000;

/** The server's time, with the exchange unless the device must first correct its clock and what it wrote with it. */
export type SyncAnswer = { now: number } & (SyncResponse | { skewed: true });

/** A write the server took back, each key restamped with the value it keeps. */
export type Refusal = { id: string; keys: string[] };

export type SyncResponse = Cursor & {
	records: Rec[];
	refused: Refusal[];
	// Positions in the push of what isn't a record: the rest went in.
	rejected: number[];
	// Set when `records` is all the server has, with the `base/id` of its images: what a device holds beyond it, the server lacks.
	whole: { images: string[] } | null;
};

export const MAX_PUSH = 1000;

// Under the 512K body adapter-node takes when the server sets no BODY_SIZE_LIMIT.
const MAX_PUSH_BYTES = 400_000;
const utf8 = new TextEncoder();

/** The dirty records one sync request carries: never empty when some are dirty, even one over the limit. */
export function pushBatch(dirty: Rec[]): Rec[] {
	const batch: Rec[] = [];
	let bytes = 0;
	for (const rec of dirty.slice(0, MAX_PUSH)) {
		bytes += utf8.encode(JSON.stringify(rec)).length + 1;
		if (batch.length > 0 && bytes > MAX_PUSH_BYTES) {
			break;
		}
		batch.push(rec);
	}
	return batch;
}

export function isSyncRequest(value: unknown): value is RawSyncRequest {
	if (typeof value !== 'object' || value === null) {
		return false;
	}

	const { watermark, mark, push, now } = value as Record<string, unknown>;

	return (
		typeof watermark === 'number' &&
		Number.isInteger(watermark) &&
		watermark >= 0 &&
		(mark === undefined || typeof mark === 'string') &&
		(now === undefined || typeof now === 'number') &&
		Array.isArray(push) &&
		push.length <= MAX_PUSH
	);
}
