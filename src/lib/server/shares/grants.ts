import { createHash } from 'node:crypto';

import type { SQL } from 'drizzle-orm';
import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm';

import { PATH, SOURCE, hasPath, hasSource } from '../../core/access.ts';
import type { Kind, Rec, Value } from '../../core/model.ts';
import { CREATED, DELETED, isDeleted } from '../../core/model.ts';
import type { Role } from '../../core/shared.ts';
import { readsElsewhere, sharedBase, sharedBaseId, sharedTableId } from '../../core/shared.ts';
import { markValue } from '../../core/source.ts';
import { records, shares, users } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';

/** One table shared with an account, and where its records really are. */
export type Grant = {
	ownerId: string;
	owner: string;
	guest: string;
	role: Role;
	table: string;
	/** The base the guest knows it by. */
	base: string;
	/** The owner's base that holds it. */
	home: string;
};

export function storedRecord(tx: Executor, userId: string, id: string): Rec | undefined {
	return tx
		.select({ record: records.record })
		.from(records)
		.where(and(eq(records.userId, userId), eq(records.id, id)))
		.get()?.record;
}

/** The table while its owner still has it: a deleted one is out of reach until they bring it back. */
export function sharedHome(tx: Executor, ownerId: string, table: string): string | null {
	const rec = storedRecord(tx, ownerId, table);
	if (rec?.kind !== 'table' || isDeleted(rec)) return null;
	const base = storedRecord(tx, ownerId, rec.base);
	return base?.kind === 'base' && !isDeleted(base) ? base.id : null;
}

function grants(tx: Executor, userId: string, table?: string): Grant[] {
	const me = tx
		.select({ email: users.email })
		.from(users)
		.where(and(eq(users.id, userId), isNotNull(users.emailVerifiedAt)))
		.get();
	if (me === undefined) return [];
	const found = tx
		.select({
			ownerId: shares.ownerId,
			owner: users.email,
			table: shares.tableId,
			role: shares.role
		})
		.from(shares)
		.innerJoin(users, eq(users.id, shares.ownerId))
		.where(
			and(eq(shares.email, me.email), table === undefined ? undefined : eq(shares.tableId, table))
		)
		.orderBy(asc(shares.createdAt), asc(shares.ownerId))
		.all();
	const out = new Map<string, Grant>();
	for (const share of found) {
		const base = sharedBaseId(share.table);
		if (share.ownerId === userId || base === null || out.has(share.table)) continue;
		// Ids are the owner's to choose: one naming a record of the guest's would slip rows under it.
		if (storedRecord(tx, userId, share.table) !== undefined) continue;
		const home = sharedHome(tx, share.ownerId, share.table);
		if (home !== null) out.set(share.table, { ...share, guest: me.email, base, home });
	}
	return [...out.values()];
}

/** The tables shared with an account; of two under one id, the first shared. */
export function grantsOf(tx: Executor, userId: string): Grant[] {
	return grants(tx, userId);
}

/** The grant behind a shared base, null once it is gone. */
export function grantOf(tx: Executor, userId: string, base: string): Grant | null {
	const table = sharedTableId(base);
	return table === null ? null : (grants(tx, userId, table)[0] ?? null);
}

/** The records of the shared table and nothing else of its base. */
export function within({ ownerId, home, table }: Grant): SQL | undefined {
	return and(
		eq(records.userId, ownerId),
		eq(records.baseId, home),
		or(eq(records.id, table), eq(sql`json_extract(${records.record}, '$.parent')`, table))
	);
}

export function recordsIn(tx: Executor, grant: Grant, kind?: Kind): Rec[] {
	return tx
		.select({ record: records.record })
		.from(records)
		.where(
			and(
				within(grant),
				kind === undefined ? undefined : eq(sql`json_extract(${records.record}, '$.kind')`, kind)
			)
		)
		.orderBy(records.seq)
		.all()
		.map(({ record }) => record);
}

export function baseOf(grant: Grant): Rec {
	return sharedBase(grant.base, grant.owner, grant.role);
}

function only(rec: Rec, data: Record<string, Value>): Rec {
	const clocks = Object.fromEntries(
		Object.entries(rec.clocks).filter(([at]) => at.split('/', 1)[0] in data)
	);
	return { ...rec, data, clocks };
}

export function tombstone(rec: Rec): Rec {
	return {
		...rec,
		data: { [DELETED]: true },
		clocks: { [DELETED]: rec.clocks[DELETED] ?? Object.values(rec.clocks).toSorted().at(-1) ?? '' }
	};
}

/** What a guest may read of the owner's records: the table, its fields but those reading other tables, its views, and its rows' cells in those fields. */
export class Shown {
	private readonly fields: Map<string, Rec>;

	constructor(
		private readonly grant: Grant,
		fields: Rec[]
	) {
		const own = new Set(fields.map((field) => field.id));
		this.fields = new Map(
			fields
				.filter(
					(field) =>
						!isDeleted(field) &&
						field.data.type !== 'link' &&
						!(field.data.type === 'formula' && readsElsewhere(field.data.expr, own))
				)
				.map((field) => [field.id, field])
		);
	}

	/** Names the set of fields: rows sent before it changed lack the cells of one that came back. */
	print(): string {
		return createHash('sha256')
			.update([...this.fields.keys()].toSorted().join())
			.digest('hex')
			.slice(0, 16);
	}

	/** Null for a record that isn't the table's. */
	of(rec: Rec): Rec | null {
		const { table, base } = this.grant;
		if (rec.kind === 'table') {
			if (rec.id !== table) return null;
			const { name = null, order = null } = rec.data;
			const data: Record<string, Value> = { name, order };
			// That a source fills it, and nothing of the source.
			if (hasSource(rec)) data[SOURCE] = markValue({ name: '', problem: null, at: null });
			return { ...only(rec, data), base, parent: base };
		}
		if (rec.kind === 'base' || rec.parent !== table) return null;
		const mine = { ...rec, base };
		if (isDeleted(rec) || (rec.kind === 'field' && !this.fields.has(rec.id))) {
			return tombstone(mine);
		}
		if (rec.kind === 'field' && hasPath(rec)) {
			return { ...mine, data: { ...rec.data, [PATH]: '*' } };
		}
		if (rec.kind !== 'row') return mine;
		return only(
			mine,
			Object.fromEntries(
				Object.entries(rec.data).filter(
					([key]) => key === CREATED || key === DELETED || this.fields.has(key)
				)
			)
		);
	}
}

export function shownIn(tx: Executor, grant: Grant): Shown {
	return new Shown(grant, recordsIn(tx, grant, 'field'));
}
