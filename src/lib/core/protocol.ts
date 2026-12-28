import type { Rec } from './model.ts';
import type { Invitation } from './shared.ts';

/** What a device has seen of the server's writes; `mark` names the history they belong to. */
export type Cursor = { watermark: number; mark?: string };

/** `now` is the device's time as it asks; left out, its clock isn't checked. */
export type SyncRequest = Cursor & {
	push: Rec[];
	now?: number;
	// Whose rows the device holds; an installed app from before says nothing.
	owner?: string;
	// By shared base, how far this device has seen each; left out when it holds none.
	shares?: Record<string, Cursor>;
	// A store's first request: only then is the account said to be new.
	first?: true;
};

/** A shared table the account said yes to: with its records when the request named it. */
export type SharedTable = {
	table: string;
	base: Rec;
	changes?: Cursor & { records: Rec[]; whole: boolean };
};

/** As it arrives: each pushed item is checked on its own. */
export type RawSyncRequest = Omit<SyncRequest, 'push'> & { push: unknown[] };

/** A device holding another account's rows: nothing is taken from it nor sent to it. */
export const OTHER_OWNER = 412;

/** On a write, the account whose data the client holds. */
export const OWNER_HEADER = 'x-torsel-owner';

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
	// Every shared table the account said yes to; left out when there is none and the request named none.
	shared?: SharedTable[];
	// What waits for the account's answer; left out when nothing does.
	invitations?: Invitation[];
	// The account's own tables that someone else can open; left out when there is none.
	sharedOut?: string[];
	// The account is new and has no record: the device sends it the examples.
	newAccount?: true;
};

export const MAX_PUSH = 1000;

// Under the 512K body adapter-node takes when the server sets no BODY_SIZE_LIMIT.
const MAX_PUSH_BYTES = 400_000;
const utf8 = new TextEncoder();

const bytesOf = (value: unknown): number => utf8.encode(JSON.stringify(value)).length;

/** The most a record grows to, whoever writes it: under the 4M body the server takes as we start it. */
export const MAX_RECORD = 2_000_000;

/** The most a guest makes a row grow to: the owner's next edit sends the row whole, and must still fit a push. */
export const MAX_GUEST_RECORD = 250_000;

/** Whether a write takes a record past `max`; one already past it may still shrink or stay as it is. */
export function outgrown(before: Rec | undefined, after: Rec, max: number): boolean {
	return (
		bytesOf(after) > max && (before === undefined || bytesOf(after.data) > bytesOf(before.data))
	);
}

/** The dirty records one sync request carries: never empty when some are dirty, even one over the limit. */
export function pushBatch(dirty: Rec[]): Rec[] {
	const batch: Rec[] = [];
	let bytes = 0;
	for (const rec of dirty.slice(0, MAX_PUSH)) {
		bytes += bytesOf(rec) + 1;
		if (batch.length > 0 && bytes > MAX_PUSH_BYTES) {
			break;
		}
		batch.push(rec);
	}
	return batch;
}

const MAX_SHARES = 1000;

function isCursor(value: unknown): value is Cursor {
	if (typeof value !== 'object' || value === null) return false;
	const { watermark, mark } = value as Record<string, unknown>;
	return (
		typeof watermark === 'number' &&
		Number.isInteger(watermark) &&
		watermark >= 0 &&
		(mark === undefined || typeof mark === 'string')
	);
}

function isShares(value: unknown): value is Record<string, Cursor> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const cursors = Object.values(value);
	return cursors.length <= MAX_SHARES && cursors.every(isCursor);
}

export function isSyncRequest(value: unknown): value is RawSyncRequest {
	if (typeof value !== 'object' || value === null) {
		return false;
	}

	const { push, now, owner, shares } = value as Record<string, unknown>;

	return (
		isCursor(value) &&
		(shares === undefined || isShares(shares)) &&
		(now === undefined || typeof now === 'number') &&
		(owner === undefined || typeof owner === 'string') &&
		Array.isArray(push) &&
		push.length <= MAX_PUSH
	);
}
