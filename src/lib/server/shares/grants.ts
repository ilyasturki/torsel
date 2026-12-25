import { createHash } from 'node:crypto';

import type { SQL } from 'drizzle-orm';
import { and, asc, eq, or, sql } from 'drizzle-orm';

import { PATH, SOURCE, hasPath, hasSource } from '../../core/access.ts';
import type { ChoiceSource, Kind, Rec, Value } from '../../core/model.ts';
import { leftOut, spaceOf } from '../../core/workspace.ts';
import { CREATED, DELETED, isDeleted } from '../../core/model.ts';
import { isSqlName } from '../../core/ids.ts';
import type { Role } from '../../core/shared.ts';
import { readsElsewhere, sharedBase, sharedBaseId, sharedTableId } from '../../core/shared.ts';
import { compositeOf } from '../../core/parts.ts';
import { fitsCell, shownConfig, shownField } from '../../core/shown.ts';
import { markValue } from '../../core/source.ts';
import { records, shares, users } from '../db/schema.ts';
import type { Executor } from '../db/seq.ts';

/** One table shared with an account, and where its records really are. */
export type Grant = {
	ownerId: string;
	owner: string;
	guestId: string;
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
	// Where its records are, as long as the space it is shown in is there.
	const space = storedRecord(
		tx,
		ownerId,
		spaceOf(rec, (id) => storedRecord(tx, ownerId, id))
	);
	return space?.kind === 'base' && (!isDeleted(space) || leftOut(space, rec)) ? rec.base : null;
}

/** The base a guest of this owner knows the table by. */
export function guestBase(ownerId: string, table: string): string | null {
	return sharedBaseId(table, createHash('sha256').update(ownerId).digest('hex').slice(0, 12));
}

function grants(tx: Executor, userId: string, table?: string): Grant[] {
	return tx
		.select({
			ownerId: shares.ownerId,
			owner: users.email,
			guest: shares.email,
			table: shares.tableId,
			role: shares.role
		})
		.from(shares)
		.innerJoin(users, eq(users.id, shares.ownerId))
		.where(
			and(eq(shares.guestId, userId), table === undefined ? undefined : eq(shares.tableId, table))
		)
		.orderBy(asc(shares.createdAt), asc(shares.ownerId))
		.all()
		.flatMap((share) => {
			const base = guestBase(share.ownerId, share.table);
			// Ids are the owner's to choose: one naming a record of the guest's would slip rows under it.
			if (base === null || storedRecord(tx, userId, share.table) !== undefined) return [];
			const home = sharedHome(tx, share.ownerId, share.table);
			return home === null ? [] : [{ ...share, guestId: userId, base, home }];
		});
}

/** The tables an account said yes to. */
export function grantsOf(tx: Executor, userId: string): Grant[] {
	return grants(tx, userId);
}

/** The grant behind a shared base, null once it is gone. */
export function grantOf(tx: Executor, userId: string, base: string): Grant | null {
	const table = sharedTableId(base);
	if (table === null) return null;
	return grants(tx, userId, table).find((grant) => grant.base === base) ?? null;
}

/** The records of these ids in the other owners' tables the account said yes to; with `before`, only those older than `ownerId`'s own. */
function clashes(tx: Executor, userId: string, ownerId: string, ids: string[], before: boolean) {
	return tx.all<{ id: string; ownerId: string; tableId: string }>(sql`
		select theirs.id as id, held.owner_id as ownerId, held.table_id as tableId
		from json_each(${JSON.stringify(ids)}) as asked
		join shares as held on held.guest_id = ${userId} and held.owner_id <> ${ownerId}
		join records as theirs on theirs.user_id = held.owner_id and theirs.id = asked.value
		where (theirs.id = held.table_id or json_extract(theirs.record, '$.parent') = held.table_id)
		${
			before
				? sql`and theirs.rowid < (
					select mine.rowid from records as mine
					where mine.user_id = ${ownerId} and mine.id = theirs.id
				)`
				: sql``
		}`);
}

/** The ids of a shared table that another one shared with the guest had first: whoever copies an id never stands in for its owner. */
export function copiedIn(tx: Executor, grant: Grant, ids: string[]): Set<string> {
	return new Set(
		ids.length === 0
			? []
			: clashes(tx, grant.guestId, grant.ownerId, ids, true).map((held) => held.id)
	);
}

/** The table shared with the account that keeps it from taking this one too, null when none does. */
export function rivalOf(
	tx: Executor,
	userId: string,
	ownerId: string,
	table: string
): { ownerId: string; tableId: string } | null {
	const ids = tx
		.select({ id: records.id })
		.from(records)
		.where(
			and(
				eq(records.userId, ownerId),
				or(eq(records.id, table), eq(sql`json_extract(${records.record}, '$.parent')`, table))
			)
		)
		.all()
		.map(({ id }) => id);
	return clashes(tx, userId, ownerId, ids, false)[0] ?? null;
}

/** The records of the shared table and nothing else of its base. */
type Scope = Pick<Grant, 'ownerId' | 'home' | 'table'>;

export function within({ ownerId, home, table }: Scope): SQL | undefined {
	return and(
		eq(records.userId, ownerId),
		eq(records.baseId, home),
		or(eq(records.id, table), eq(sql`json_extract(${records.record}, '$.parent')`, table))
	);
}

export function recordsIn(tx: Executor, grant: Scope, kind?: Kind): Rec[] {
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

const scalars = (data: Record<string, Value>): Record<string, Value> =>
	Object.fromEntries(
		Object.entries(data).map(([key, value]) => [key, typeof value === 'object' ? null : value])
	);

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
						isSqlName(field.id) &&
						field.data.type !== 'link' &&
						!(field.data.type === 'formula' && readsElsewhere(field.data.expr, own))
				)
				.map((field) => [field.id, field])
		);
	}

	/** Names what the guest gets of a row: rows sent before it changed lack the cells of a field that came back. */
	print(): string {
		const fields = [...this.fields].map(([id, { data }]) => `${id}:${String(data.type)}`);
		return createHash('sha256')
			.update([this.grant.role, ...fields.toSorted()].join())
			.digest('hex')
			.slice(0, 16);
	}

	private foreign(item: Value): boolean {
		const field =
			typeof item === 'object' && item !== null && 'field' in item ? item.field : undefined;
		return (
			(typeof field === 'string' && !this.fields.has(field)) ||
			readsElsewhere(JSON.stringify(item), this.fields)
		);
	}

	/** Without the filters, sorts and rules that read what the guest doesn't get. */
	private view(rec: Rec): Rec {
		const key = compositeOf('view') as string;
		const { name = null, type = null, order = null } = rec.data;
		const kept = Object.entries(shownConfig(rec.data[key]))
			// A form source in another table is made of its ids.
			.filter(
				([setting, value]) =>
					setting !== 'source' || (value as ChoiceSource).table === this.grant.table
			)
			.map(([setting, value]) => [
				setting,
				Array.isArray(value) ? value.filter((item) => !this.foreign(item)) : value
			]);
		return only(rec, { ...scalars({ name, type, order }), [key]: Object.fromEntries(kept) });
	}

	/** Null for a record that isn't the table's. */
	of(rec: Rec): Rec | null {
		const { table, base } = this.grant;
		if (rec.kind === 'table') {
			if (rec.id !== table) return null;
			const { name = null, order = null } = rec.data;
			const data = scalars({ name, order });
			// That a source fills it, and nothing of the source.
			if (hasSource(rec)) data[SOURCE] = markValue({ name: '', problem: null, at: null });
			return { ...only(rec, data), base, parent: base };
		}
		if (rec.kind === 'base' || rec.parent !== table) return null;
		const mine = { ...rec, base };
		if (isDeleted(rec) || (rec.kind === 'field' && !this.fields.has(rec.id))) {
			return tombstone(mine);
		}
		if (rec.kind === 'field') {
			const data = shownField(rec.data, this.grant.role);
			if (hasPath(rec)) data[PATH] = '*';
			return only(mine, data);
		}
		if (rec.kind === 'view') return this.view(mine);
		return only(
			mine,
			Object.fromEntries(
				Object.entries(rec.data).flatMap(([key, value]) => {
					if (key === CREATED) return [[key, typeof value === 'number' ? value : null]];
					if (key === DELETED) return [[key, value]];
					const field = this.fields.get(key);
					if (field === undefined) return [];
					return [[key, fitsCell(field.data.type, value) ? value : null]];
				})
			)
		);
	}
}

export function shownIn(tx: Executor, grant: Grant): Shown {
	return new Shown(grant, recordsIn(tx, grant, 'field'));
}
