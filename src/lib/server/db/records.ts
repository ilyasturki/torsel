import { randomUUID } from 'node:crypto';

import type { SQL } from 'drizzle-orm';
import { and, count, eq, gt, inArray, max, ne, sql } from 'drizzle-orm';

import type { Actor, Lookup } from '../../core/access.ts';
import { canWrite, lockedKeys } from '../../core/access.ts';
import { Hlc, MAX_AHEAD_MS, SEEDED, parseClock } from '../../core/clock.ts';
import { stampAll } from '../../core/diff.ts';
import { latestClock, merge, sameRec } from '../../core/merge.ts';
import type { Change, Kind, Rec } from '../../core/model.ts';
import { CREATED, DELETED, isDeleted, isRec } from '../../core/model.ts';
import { keyOf, movedKeys } from '../../core/parts.ts';
import type {
	Cursor,
	RawSyncRequest,
	Refusal,
	SharedTable,
	SyncResponse
} from '../../core/protocol.ts';
import { MAX_GUEST_RECORD, MAX_RECORD, outgrown } from '../../core/protocol.ts';
import {
	BY_GUEST,
	DELETED_BY,
	deletedBy,
	isSharedBase,
	openedToGuests
} from '../../core/shared.ts';
import { fitsCell, outgrows } from '../../core/shown.ts';
import { MAX_CELL } from '../../core/values.ts';
import { Workspace, leftOut, spaceOf } from '../../core/workspace.ts';
import type { Grant, Shown } from '../shares/grants.ts';
import {
	baseOf,
	copiedIn,
	grantOf,
	grantsOf,
	recordsIn,
	shownIn,
	storedRecord as stored,
	tombstone,
	within
} from '../shares/grants.ts';
import { GuestImages } from '../shares/images.ts';
import { invitationsOf, sharedOutBy } from '../shares/invitations.ts';
import { track } from '../track.ts';
import type { Database } from './client.ts';
import { WRITER } from './client.ts';
import { blobs, records, syncMarks, users } from './schema.ts';
import type { Executor } from './seq.ts';
import { claimSeq } from './seq.ts';

const SERVER_NODE = 'srv';

// Per account: writes in one millisecond stay ordered, and no account's future-dated record skews another's.
const clocks = new Map<string, Hlc>();

function clockOf(userId: string): Hlc {
	let hlc = clocks.get(userId);
	if (hlc === undefined) {
		hlc = new Hlc(SERVER_NODE);
		clocks.set(userId, hlc);
	}
	return hlc;
}

/** Who writes inside one transaction, in which account, and that account's records as it reads them, each once. */
type Writer = {
	tx: Executor;
	actor: Actor;
	account: string;
	get: Lookup;
	held: Map<string, Rec | undefined>;
};

function writerOf(tx: Executor, actor: Actor, account: string): Writer {
	const held = new Map<string, Rec | undefined>();
	const get = (id: string): Rec | undefined => {
		if (!held.has(id)) {
			held.set(id, stored(tx, account, id));
		}
		return held.get(id);
	};
	return { tx, actor, account, get, held };
}

/** Refused keys get the stored value back under a newer clock so the writer converges; a refused creation is tombstoned. */
function guarded(writer: Writer, existing: Rec | undefined, incoming: Rec, refused: string[]): Rec {
	const [sent, held] = [incoming, existing].map((rec) => latestClock(rec, refused));
	const clock = clockOf(writer.account).tick(sent > held ? sent : held);

	if (
		existing === undefined &&
		Object.keys(incoming.clocks).every((key) => refused.includes(keyOf(key)))
	) {
		const { id, kind, base, parent } = incoming;
		return { id, kind, base, parent, data: { [DELETED]: true }, clocks: { [DELETED]: clock } };
	}

	const data = { ...incoming.data };
	const kept = { ...incoming.clocks };
	for (const key of refused) delete data[key];
	for (const key of Object.keys(kept)) {
		if (refused.includes(keyOf(key))) delete kept[key];
	}
	const rec = merge(existing, { ...incoming, data, clocks: kept });
	for (const key of Object.keys(rec.clocks)) {
		if (refused.includes(keyOf(key))) delete rec.clocks[key];
	}
	for (const key of refused) {
		rec.data[key] = existing?.data[key] ?? null;
		rec.clocks[key] = clock;
	}
	return rec;
}

/** A clock from the future would beat every later edit: it becomes the server's time. One the record already holds stays. */
function bounded(writer: Writer, existing: Rec | undefined, incoming: Rec): Rec {
	const limit = Date.now() + MAX_AHEAD_MS;
	const late = Object.entries(incoming.clocks).filter(([key, sent]) => {
		const { wall } = parseClock(sent);
		const held = existing?.clocks[key] ?? existing?.clocks[keyOf(key)];
		return wall > limit && (held === undefined || wall > parseClock(held).wall);
	});
	if (late.length === 0) return incoming;
	const clock = clockOf(writer.account).tick(
		latestClock(
			existing,
			late.map(([key]) => key)
		)
	);
	return {
		...incoming,
		clocks: { ...incoming.clocks, ...Object.fromEntries(late.map(([key]) => [key, clock])) }
	};
}

/** The owner's own deletion of a row takes the place of a guest's, even one made after it: only the owner undoes theirs. */
function outranking(writer: Writer, existing: Rec | undefined, incoming: Rec): Rec {
	if (existing === undefined || deletedBy(existing) === null) return incoming;
	if (!isDeleted(incoming) || deletedBy(incoming) !== null) return incoming;
	const clock = clockOf(writer.account).tick(latestClock(existing, [DELETED]));
	return { ...incoming, clocks: { ...incoming.clocks, [DELETED]: clock } };
}

type Merged = { rec: Rec; refused: string[]; created: boolean };

/** The table with the space it just left on record: that space's change feed owes its mirrors the news. */
function leaving(writer: Writer, table: Rec, from: string): Rec {
	const left = Array.isArray(table.data.formerly) ? table.data.formerly : [];
	const clock = clockOf(writer.account).tick(latestClock(table, ['formerly']));
	return {
		...table,
		data: { ...table.data, formerly: [...new Set([...left, from])] },
		clocks: { ...table.clocks, formerly: clock }
	};
}

// The changes feed of the space a table arrives in reads past its cursor: its records go out again.
function resend({ tx, account }: Writer, table: Rec): void {
	const whole = { ownerId: account, home: table.base, table: table.id };
	const rest = and(within(whole), ne(records.id, table.id));
	const found = tx.select({ count: count() }).from(records).where(rest).get()?.count ?? 0;
	const first = claimSeq(tx, account, found);
	// One statement: rewriting each row is most of what a move of a big table costs.
	tx.run(sql`
		UPDATE ${records} SET seq = moved.seq
		FROM (
			SELECT ${records.id} AS id, ${first} - 1 + row_number() OVER (ORDER BY ${records.seq}) AS seq
			FROM ${records} WHERE ${rest}
		) AS moved
		WHERE ${records.userId} = ${account} AND ${records.id} = moved.id
	`);
}

/** The space a table shows in: for one left out of a deleted space, only the whole account tells. */
function shownSpace(writer: Writer, table: Rec): string {
	const space = spaceOf(table, writer.get);
	const held = writer.get(space);
	return held !== undefined && leftOut(held, table)
		? loadWorkspace(writer.tx, writer.account).spaceOf(table)
		: space;
}

/** Tables shown elsewhere while their space was deleted go back to it: both change feeds are told. */
function recall(writer: Writer, deleted: Rec): void {
	const ws = loadWorkspace(writer.tx, writer.account);
	const back = ws
		.shape()
		.filter(
			(table) =>
				table.kind === 'table' &&
				!isDeleted(table) &&
				spaceOf(table, (id) => ws.get(id)) === deleted.id &&
				leftOut(deleted, table)
		);
	// As it was, to know where each one showed.
	ws.replace(deleted);
	for (const table of back) {
		store(writer, leaving(writer, table, ws.spaceOf(table)));
		resend(writer, table);
	}
}

function store({ tx, account, held }: Writer, rec: Rec): void {
	const seq = claimSeq(tx, account);
	const values = { userId: account, id: rec.id, baseId: rec.base, seq, record: rec };

	tx.insert(records)
		.values(values)
		.onConflictDoUpdate({ target: [records.userId, records.id], set: values })
		.run();
	held.set(rec.id, rec);
}

/** Merges one record into the writer's own account; the settled record, and the keys refused. */
function mergeOwn(writer: Writer, pushed: Rec): Merged {
	const { actor } = writer;
	const existing = writer.get(pushed.id);
	const incoming = outranking(writer, existing, bounded(writer, existing, pushed));

	if (existing !== undefined && existing.kind !== incoming.kind) {
		return { rec: existing, refused: [], created: false };
	}

	const keys = movedKeys(existing, incoming);
	// After a rollback a device sends back what a connector wrote: the server's own clocks tell it from the device's edits.
	const ours = (key: string): boolean => {
		const sent = Object.entries(pushed.clocks).filter(([at]) => keyOf(at) === key);
		return (
			actor.path === 'device' &&
			sent.length > 0 &&
			sent.every(([, clock]) => parseClock(clock).node === SERVER_NODE)
		);
	};
	const returned = existing === undefined && ours(CREATED);
	const get: Lookup = (id) => (returned && id === incoming.id ? incoming : writer.get(id));
	// A record it may not create is refused whole, one that carries no key included.
	const barred =
		existing === undefined && !returned && !canWrite(writer.get, actor, incoming, [CREATED]);
	let refused = barred
		? keys.length === 0
			? [CREATED]
			: keys
		: lockedKeys(
				get,
				actor,
				incoming,
				keys.filter((key) => !ours(key))
			);
	const settled = (): Rec =>
		refused.length === 0 ? merge(existing, incoming) : guarded(writer, existing, incoming, refused);
	let rec = settled();
	if (outgrown(existing, rec, MAX_RECORD)) {
		refused = keys.filter((key) => existing === undefined || key !== DELETED);
		rec = settled();
	}

	if (existing !== undefined && sameRec(existing, rec)) {
		return { rec, refused, created: false };
	}
	const from =
		existing !== undefined &&
		rec.kind === 'table' &&
		(existing.data.space ?? null) !== (rec.data.space ?? null)
			? shownSpace(writer, existing)
			: undefined;
	if (from !== undefined) rec = leaving(writer, rec, from);
	store(writer, rec);
	if (from !== undefined) resend(writer, rec);
	if (existing?.kind === 'base' && isDeleted(existing) && !isDeleted(rec)) recall(writer, existing);

	return { rec, refused, created: existing === undefined && !isDeleted(rec) };
}

/** Devices apart can delete the last two spaces between them, or move a table into one being deleted. */
function settleSpaces(writer: Writer, deleted: Rec[]): void {
	const ws = loadWorkspace(writer.tx, writer.account);
	if (ws.bases().length === 0) {
		// Only a space someone chose to delete comes back, not one whose creation was undone.
		const chosen = (base: Rec): boolean => base.data.undone !== true;
		const last = deleted.findLast(chosen) ?? ws.everChildren('', 'base').findLast(chosen);
		if (last === undefined) return;
		const clock = clockOf(writer.account).tick(latestClock(last, [DELETED]));
		store(writer, {
			...last,
			data: { ...last.data, [DELETED]: null },
			clocks: { ...last.clocks, [DELETED]: clock }
		});
		return;
	}
	const gone = new Set(deleted.map((base) => base.id));
	for (const table of ws.shape()) {
		if (table.kind !== 'table' || isDeleted(table)) continue;
		const space = ws.get(spaceOf(table, (id) => ws.get(id)));
		if (space === undefined || !gone.has(space.id) || !leftOut(space, table)) continue;
		store(writer, table);
		resend(writer, table);
	}
}

type Guest = { grant: Grant; writer: Writer; get: Lookup; images: GuestImages; shown(): Shown };

function guestOf(tx: Executor, actor: Actor, base: string): Guest | null {
	const grant = grantOf(tx, actor.user, base);
	if (grant === null) return null;
	const writer = writerOf(tx, actor, grant.ownerId);
	let shown: Shown | undefined;
	const reader = (): Shown => (shown ??= shownIn(tx, grant));
	const get: Lookup = (id) => {
		if (id === base) return baseOf(grant);
		const rec = writer.get(id);
		return rec === undefined ? undefined : (reader().of(rec) ?? undefined);
	};
	return { grant, writer, get, images: new GuestImages(tx, grant, reader), shown: reader };
}

const ROW_ID = /^r_[0-9a-z]{1,32}$/u;

/** Merges a guest's record into the owner's account: only the cells of the table's rows, and nothing written for the rest, so no refusal outdates an edit the owner hasn't sent. */
function mergeShared(guest: Guest, pushed: Rec): Omit<Merged, 'rec'> & { rec: Rec | undefined } {
	const { grant, writer, get } = guest;
	const existing = writer.get(pushed.id);
	const known = existing?.kind === 'row' && existing.parent === grant.table ? existing : undefined;
	const sent = movedKeys(known, pushed);
	const held = get(pushed.id);
	if (
		pushed.kind !== 'row' ||
		pushed.parent !== grant.table ||
		!ROW_ID.test(pushed.id) ||
		known !== existing
	) {
		return { rec: held, refused: sent, created: false };
	}

	const locked = new Set(lockedKeys(get, writer.actor, pushed, sent));
	const gone = existing !== undefined && isDeleted(existing);
	const leaves = existing !== undefined && pushed.data[DELETED] === true;
	const moved = sent.filter((key) =>
		key === DELETED
			? // Deleted again, the row would forget who deleted it first.
				!(gone && leaves)
			: // The row keeps the cells its owner last saw on it, for the day they bring it back.
				!leaves
	);
	// A guest undoes a guest's deletion, never the owner's, and writes nothing in a row that stays deleted.
	if (gone && (deletedBy(existing) === null || !moved.includes(DELETED))) {
		return { rec: held, refused: moved, created: false };
	}
	const refused = moved.filter(
		(key) =>
			locked.has(key) ||
			pushed.clocks[key] === undefined ||
			pushed.data[key] === undefined ||
			(key === CREATED
				? typeof pushed.data[key] !== 'number'
				: key !== DELETED &&
					(!fitsCell(get(key)?.data.type, pushed.data[key]) ||
						outgrows(pushed.data[key], existing?.data[key], MAX_CELL)))
	);
	const kept = moved.filter((key) => !refused.includes(key));
	// A new row states when it was made: without that, nothing it carries makes one.
	if (kept.length === 0 || (existing === undefined && !kept.includes(CREATED))) {
		return { rec: held, refused: existing === undefined ? sent : refused, created: false };
	}

	const latest = Date.now() + MAX_AHEAD_MS;
	const mergedWith = (keys: string[]): Rec => {
		const incoming = bounded(writer, existing, {
			id: pushed.id,
			kind: 'row',
			base: grant.home,
			parent: grant.table,
			data: Object.fromEntries(
				keys.map((key) => {
					const value = pushed.data[key];
					if (key === CREATED) return [key, Math.min(Math.max(Number(value), 0), latest)];
					return get(key)?.data.type === 'image'
						? [key, guest.images.cell(value, existing?.data[key])]
						: [key, value];
				})
			),
			clocks: Object.fromEntries(keys.map((key) => [key, pushed.clocks[key]]))
		});
		const written = keys.find((key) => key !== DELETED);
		if (written !== undefined && existing?.data[BY_GUEST] === undefined) {
			incoming.data[BY_GUEST] = true;
			incoming.clocks[BY_GUEST] = incoming.clocks[written];
		}
		if (DELETED in incoming.data) {
			const deleted = incoming.data[DELETED] === true;
			incoming.data[DELETED] = deleted ? true : null;
			if (deleted) {
				incoming.data[DELETED_BY] = grant.guest;
				incoming.clocks[DELETED_BY] = incoming.clocks[DELETED];
			}
		}
		return merge(existing, incoming);
	};
	let rec = mergedWith(kept);
	if (outgrown(existing, rec, MAX_GUEST_RECORD)) {
		if (existing === undefined || !kept.includes(DELETED)) {
			return { rec: held, refused: sent, created: false };
		}
		refused.push(...kept.filter((key) => key !== DELETED));
		rec = mergedWith([DELETED]);
	}
	if (existing === undefined || !sameRec(existing, rec)) store(writer, rec);
	return {
		rec: guest.shown().of(rec) ?? undefined,
		refused,
		created: existing === undefined && !isDeleted(rec)
	};
}

/** Marks the table as one a guest could write in, for good: its owner's devices then calculate it with a stranger's limits. */
export function openToGuests(tx: Executor, ownerId: string, tableId: string): void {
	const writer = writerOf(tx, { user: ownerId, path: 'device' }, ownerId);
	const table = writer.get(tableId);
	if (table === undefined || openedToGuests(table)) return;
	const clock = clockOf(ownerId).tick(latestClock(table));
	store(writer, {
		...table,
		data: { ...table.data, [BY_GUEST]: true },
		clocks: { ...table.clocks, [BY_GUEST]: clock }
	});
}

/** The one way a record reaches an account: the writer's own, or the owner's for a table shared with them. */
class Router {
	readonly own: Writer;
	private readonly guests = new Map<string, Guest | null>();

	constructor(
		private readonly tx: Executor,
		private readonly actor: Actor
	) {
		this.own = writerOf(tx, actor, actor.user);
	}

	guest(base: string): Guest | null {
		let guest = this.guests.get(base);
		if (guest === undefined) {
			guest = guestOf(this.tx, this.actor, base);
			this.guests.set(base, guest);
		}
		return guest;
	}

	/** `rec` is what the account now holds, undefined when it is none of the writer's. */
	merge(rec: Rec): Omit<Merged, 'rec'> & { rec: Rec | undefined } {
		if (!isSharedBase(rec.base)) return mergeOwn(this.own, rec);
		const guest = this.guest(rec.base);
		return guest === null
			? {
					rec: undefined,
					refused: [...new Set(Object.keys(rec.clocks).map(keyOf))],
					created: false
				}
			: mergeShared(guest, rec);
	}
}

/** Counts what one committed write created: a connector's scheduled rows are no one's action. */
function trackCreated(actor: Actor, created: Kind[]): void {
	for (const kind of created) {
		if (kind === 'table') track('table_created', actor.user, { via: actor.path });
	}
	if (actor.path !== 'connector' && created.includes('row')) {
		track('rows_added', actor.user, { via: actor.path });
	}
}

const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

function isNewAccount(tx: Executor, userId: string): true | undefined {
	const user = tx
		.select({ createdAt: users.createdAt })
		.from(users)
		.where(eq(users.id, userId))
		.get();
	if (user === undefined || Date.now() - user.createdAt.getTime() > NEW_ACCOUNT_MS) return;
	const one = tx.select({ seq: records.seq }).from(records).where(eq(records.userId, userId));
	return one.limit(1).get() === undefined ? true : undefined;
}

function markOf(tx: Executor, userId: string, seq: number): string | undefined {
	return tx
		.select({ mark: syncMarks.mark })
		.from(syncMarks)
		.where(and(eq(syncMarks.userId, userId), eq(syncMarks.seq, seq)))
		.get()?.mark;
}

function giveMark(tx: Executor, userId: string, seq: number): string {
	const given = markOf(tx, userId, seq);
	if (given !== undefined) return given;
	const mark = randomUUID();
	tx.insert(syncMarks).values({ userId, seq, mark }).run();
	return mark;
}

function storedImages(tx: Executor, userId: string): string[] {
	return tx
		.select({ baseId: blobs.baseId, id: blobs.id })
		.from(blobs)
		.where(eq(blobs.userId, userId))
		.all()
		.map(({ baseId, id }) => `${baseId}/${id}`);
}

/** A guest who deleted a row still holds its cells, for an undo: the bare tombstone tells them nothing new. */
function sameShown(shown: Rec, held: Rec | undefined): boolean {
	return held !== undefined && isDeleted(shown) && isDeleted(held)
		? shown.clocks[DELETED] === held.clocks[DELETED]
		: sameRec(shown, held);
}

/** What a guest has not seen of a table: all of it when the cursor isn't of this history, or of these fields. */
function sharedChanges(
	tx: Executor,
	{ grant, shown }: Guest,
	cursor: Cursor,
	pushed: Map<string, Rec>
): NonNullable<SharedTable['changes']> {
	const { ownerId, table } = grant;
	const print = shown().print();
	const [mark, held] = (cursor.mark ?? '').split(':');
	const whole =
		cursor.watermark === 0 || held !== print || markOf(tx, ownerId, cursor.watermark) !== mark;
	// The table's last write, not the account's: a guest can't count what is written elsewhere.
	const last = tx
		.select({ seq: max(records.seq) })
		.from(records)
		.where(within(grant))
		.get()?.seq;
	const watermark = last ?? 0;
	const found = whole
		? recordsIn(tx, grant)
		: tx
				.select({ record: records.record })
				.from(records)
				.where(and(within(grant), gt(records.seq, cursor.watermark)))
				.orderBy(records.seq)
				.all()
				.map(({ record }) => record);
	const out = new Map<string, Rec>();
	const copied = copiedIn(
		tx,
		grant,
		found.map(({ id }) => id)
	);
	const show = (rec: Rec): void => {
		if (copied.has(rec.id)) return;
		const seen = shown().of(rec);
		if (seen === null || (whole && isDeleted(seen))) return;
		if (whole || !sameShown(seen, pushed.get(rec.id))) out.set(rec.id, seen);
	};
	for (const rec of found) show(rec);
	for (const { id, base } of pushed.values()) {
		const rec = base === grant.base ? stored(tx, ownerId, id) : undefined;
		if (rec !== undefined && (rec.id === table || rec.parent === table)) show(rec);
		// Refused, and nothing of the owner's to put in its place.
		else if (base === grant.base) out.set(id, tombstone(pushed.get(id) as Rec));
	}
	return {
		records: [...out.values()],
		watermark,
		mark: `${giveMark(tx, ownerId, watermark)}:${print}`,
		whole
	};
}

export function syncExchange(db: Database, actor: Actor, request: RawSyncRequest): SyncResponse {
	const created: Kind[] = [];
	const push = request.push.filter((item) => isRec(item));
	const rejected = [...request.push.keys()].filter((at) => !isRec(request.push[at]));
	const response = db.transaction((tx) => {
		const router = new Router(tx, actor);
		// Read before the push is merged. An older account keeps what it has, even nothing.
		const newAccount = request.first ? isNewAccount(tx, actor.user) : undefined;
		const out = new Map<string, Rec>();
		const refused: Refusal[] = [];
		const pushed = new Map(push.map((rec) => [rec.id, rec]));

		const deleted: Rec[] = [];
		for (const incoming of push) {
			const merged = router.merge(incoming);

			if (merged.rec?.kind === 'base' && !isSharedBase(incoming.base) && isDeleted(merged.rec)) {
				deleted.push(merged.rec);
			}

			// The examples are not something the person made.
			if (merged.created && latestClock(incoming) !== SEEDED) {
				created.push(incoming.kind);
			}
			if (merged.refused.length > 0) {
				refused.push({ id: incoming.id, keys: merged.refused });
			}
			if (
				merged.rec !== undefined &&
				!isSharedBase(incoming.base) &&
				!sameRec(merged.rec, incoming)
			) {
				out.set(merged.rec.id, merged.rec);
			}
		}

		if (deleted.length > 0) settleSpaces(router.own, deleted);

		const given = request.watermark > 0 ? markOf(tx, actor.user, request.watermark) : undefined;
		// An app older than marks sends none: its watermark stands if this history gave it.
		const followed = given !== undefined && (request.mark ?? given) === given;
		let watermark = followed ? request.watermark : 0;

		const fresh = tx
			.select({ seq: records.seq, record: records.record })
			.from(records)
			.where(and(eq(records.userId, actor.user), gt(records.seq, watermark)))
			.orderBy(records.seq)
			.all();

		for (const row of fresh) {
			watermark = row.seq;

			if (!sameRec(row.record, pushed.get(row.record.id))) {
				out.set(row.record.id, row.record);
			}
		}

		const shared = grantsOf(tx, actor.user).flatMap((grant): SharedTable[] => {
			const cursor = request.shares?.[grant.base];
			const guest = cursor === undefined ? null : router.guest(grant.base);
			return [
				{
					table: grant.table,
					base: baseOf(grant),
					...(cursor !== undefined &&
						guest !== null && { changes: sharedChanges(tx, guest, cursor, pushed) })
				}
			];
		});

		const invitations = invitationsOf(tx, actor.user);
		const sharedOut = sharedOutBy(tx, actor.user);

		return {
			records: [...out.values()],
			watermark,
			mark: giveMark(tx, actor.user, watermark),
			refused,
			rejected,
			whole: followed ? null : { images: storedImages(tx, actor.user) },
			...((shared.length > 0 || request.shares !== undefined) && { shared }),
			...(invitations.length > 0 && { invitations }),
			...(sharedOut.length > 0 && { sharedOut }),
			...(newAccount && { newAccount })
		};
	}, WRITER);
	trackCreated(actor, created);
	return response;
}

/** The account's own records, or those of one of its bases. */
export function loadWorkspace(db: Executor, userId: string, baseId?: string): Workspace {
	const scope =
		baseId === undefined
			? eq(records.userId, userId)
			: and(eq(records.userId, userId), eq(records.baseId, baseId));

	const ws = new Workspace();

	for (const row of db.select({ record: records.record }).from(records).where(scope).all()) {
		ws.put(row.record);
	}

	return ws;
}

/** The account's records but its rows, then the rows of the tables `reached` names from them. */
export function loadReached(
	db: Executor,
	userId: string,
	reached: (ws: Workspace) => Iterable<string>
): Workspace {
	const kind = sql`json_extract(${records.record}, '$.kind')`;
	const parent = sql`json_extract(${records.record}, '$.parent')`;
	const ws = new Workspace();
	const load = (where: SQL): void => {
		const found = db
			.select({ record: records.record })
			.from(records)
			.where(and(eq(records.userId, userId), where));
		for (const row of found.all()) ws.put(row.record);
	};
	load(sql`${kind} <> 'row'`);
	const tables = [...reached(ws)];
	const homes = [...new Set(tables.flatMap((id) => ws.get(id)?.base ?? []))];
	load(and(inArray(records.baseId, homes), eq(kind, 'row'), inArray(parent, tables)) as SQL);
	return ws;
}

/** `loadWorkspace`, and each table shared with the account in a base of its own. */
export function openWorkspace(db: Database, userId: string): Workspace {
	const ws = loadWorkspace(db, userId);
	db.transaction((tx) => {
		for (const grant of grantsOf(tx, userId)) addShared(tx, ws, grant);
	});
	return ws;
}

function addShared(tx: Executor, ws: Workspace, grant: Grant): void {
	const found = recordsIn(tx, grant);
	const shown = shownIn(tx, grant);
	const copied = copiedIn(
		tx,
		grant,
		found.map(({ id }) => id)
	);
	ws.put(baseOf(grant));
	for (const rec of found) {
		const seen = copied.has(rec.id) ? null : shown.of(rec);
		// An id the account already holds keeps its own record: another's can't stand in for it.
		if (seen !== null && ws.get(rec.id) === undefined) ws.put(seen);
	}
}

/** One shared table as the account sees it: empty once it is gone. */
export function openShared(db: Database, userId: string, base: string): Workspace {
	const ws = new Workspace();
	db.transaction((tx) => {
		const grant = grantOf(tx, userId, base);
		if (grant !== null) addShared(tx, ws, grant);
	});
	return ws;
}

/** Writes as `writeChanges` does, and returns what takes it back, in the order to stamp it. */
export function writeUndoable(
	db: Database,
	actor: Actor,
	ws: Workspace,
	changes: Change[]
): Change[] {
	const before = stampAll(ws, clockOf(actor.user), changes);
	const touched = [...new Set(changes.map((change) => change.id))].flatMap((id) => {
		const rec = ws.get(id);
		return rec === undefined ? [] : [rec];
	});
	const merged = db.transaction((tx) => {
		const router = new Router(tx, actor);
		return touched.map((rec) => ({ sent: rec, ...router.merge(rec) }));
	}, WRITER);
	for (const { sent, rec } of merged) {
		if (!isSharedBase(sent.base)) continue;
		if (rec === undefined) ws.drop(sent.id);
		else ws.replace(rec);
	}
	trackCreated(
		actor,
		merged.flatMap(({ sent, created }) => (created ? [sent.kind] : []))
	);
	return before;
}

/** Writes changes made on the server — an MCP call, a connector run — stamped later than anything they touch. */
export function writeChanges(db: Database, actor: Actor, ws: Workspace, changes: Change[]): Rec[] {
	const hlc = clockOf(actor.user);
	const stamped = changes.map(
		(change) =>
			ws.stamp(change, hlc.tick(latestClock(ws.get(change.id), Object.keys(change.set)))).rec
	);

	const merged = db.transaction((tx) => {
		const router = new Router(tx, actor);
		return stamped.map((rec) => router.merge(rec));
	}, WRITER);
	trackCreated(
		actor,
		merged.flatMap(({ rec, created }) => (created && rec !== undefined ? [rec.kind] : []))
	);
	return merged.flatMap(({ rec }) => (rec === undefined ? [] : [rec]));
}
