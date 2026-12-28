import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';

import { MAX_CONNECTORS } from '../../core/connector.ts';
import type { Connector, ConnectorSpec, Sample } from '../../core/connector.ts';
import { newId } from '../../core/ids.ts';
import type { Database } from '../db/client.ts';
import { WRITER } from '../db/client.ts';
import { connectors } from '../db/schema.ts';
import type { ConnectorRow } from '../db/schema.ts';
import { samples, search, sealedFor, specOf } from '../lookup/connector.ts';
import { PullFailed } from '../sources/fetch.ts';
import { open, seal } from '../sources/secrets.ts';
import { ConnectorRefused } from './spec.ts';

// Longer than the toast that offers the undo, with room for a slow network.
export const UNDO_MS = 30_000;

const stored = (userId: string, id: string) =>
	and(eq(connectors.userId, userId), eq(connectors.id, id));

const own = (userId: string, id: string) => and(stored(userId, id), isNull(connectors.removedAt));

export function readConnector(db: Database, userId: string, id: string): ConnectorRow | undefined {
	return db.select().from(connectors).where(own(userId, id)).get();
}

/** The one a search may use: the account's own, approved by the person. */
export function approvedConnector(
	db: Database,
	userId: string,
	id: string
): ConnectorRow | undefined {
	const row = readConnector(db, userId, id);
	return row === undefined || row.approvedAt === null ? undefined : row;
}

export function listConnectors(db: Database, userId: string): ConnectorRow[] {
	return db
		.select()
		.from(connectors)
		.where(and(eq(connectors.userId, userId), isNull(connectors.removedAt)))
		.orderBy(asc(connectors.createdAt), sql`rowid`)
		.all();
}

/** As the person, the assistant and a token may see it: never the key. */
export function publicConnector(row: ConnectorRow): Connector {
	// Sealed under a server key since replaced, a key is as good as none.
	const kept = row.secret !== null && open(row.secret, sealedFor(row.userId, row.id)) !== null;
	return {
		id: row.id,
		...specOf(row),
		host: new URL(row.url).host,
		hasKey: kept,
		approved: row.approvedAt !== null,
		revises: row.revises !== null,
		example: row.example,
		sample: row.sample,
		version: row.version
	};
}

// A key is only good where the person first sent it.
export function sameDoor(row: ConnectorRow, spec: ConnectorSpec): boolean {
	return (
		new URL(row.url).origin === new URL(spec.url).origin &&
		row.auth === spec.auth.kind &&
		row.authName === spec.auth.name
	);
}

function sealed(userId: string, id: string, secret: string) {
	return seal(secret, sealedFor(userId, id));
}

export type Saved = {
	/** Absent for a new one. */
	id?: string;
	spec: ConnectorSpec;
	/** A key the person typed; absent keeps the stored one where it still goes to the same place. */
	secret?: string | null;
	/** True only for the person's own hand: what anyone else proposes waits for them. */
	approved: boolean;
	example: string | null;
	sample: Sample[];
};

export function saveConnector(db: Database, userId: string, saved: Saved): ConnectorRow {
	const { spec, approved } = saved;
	return db.transaction((tx) => {
		const old =
			saved.id === undefined
				? undefined
				: tx.select().from(connectors).where(own(userId, saved.id)).get();
		if (saved.id !== undefined && old === undefined) throw new ConnectorRefused('gone');
		if (old === undefined && listConnectors(db, userId).length >= MAX_CONNECTORS) {
			throw new ConnectorRefused('count');
		}
		const id = old?.id ?? newId('c');
		const typed = saved.secret ?? '';
		const kept = old !== undefined && sameDoor(old, spec) && spec.auth.kind !== 'none';
		const secret =
			typed !== '' && spec.auth.kind !== 'none'
				? sealed(userId, id, typed)
				: kept
					? old.secret
					: null;
		const values = {
			name: spec.name,
			url: spec.url,
			body: spec.body,
			items: spec.items,
			title: spec.title,
			subtitle: spec.subtitle,
			values: spec.values,
			auth: spec.auth.kind,
			authName: spec.auth.name,
			secret,
			example: saved.example,
			sample: saved.sample,
			approvedAt: approved ? new Date() : null,
			revises: !approved && (old?.approvedAt || old?.revises) ? 'yes' : null,
			version: (old?.version ?? 0) + 1
		};
		if (old === undefined) {
			tx.insert(connectors)
				.values({ id, userId, createdAt: new Date(), ...values })
				.run();
		} else {
			tx.update(connectors).set(values).where(own(userId, id)).run();
		}
		return tx.select().from(connectors).where(own(userId, id)).get() as ConnectorRow;
	}, WRITER);
}

/** The person's yes to the version they were shown; a key may come with it or later. */
export function approveConnector(
	db: Database,
	userId: string,
	id: string,
	version: number,
	secret: string | null
): ConnectorRow {
	return db.transaction((tx) => {
		const row = tx.select().from(connectors).where(own(userId, id)).get();
		if (row === undefined) throw new ConnectorRefused('gone');
		if (row.version !== version) throw new ConnectorRefused('changed');
		const key =
			secret !== null && secret !== '' && row.auth !== 'none'
				? sealed(userId, id, secret)
				: row.secret;
		tx.update(connectors)
			.set({ secret: key, approvedAt: new Date(), revises: null, version: row.version + 1 })
			.where(own(userId, id))
			.run();
		return tx.select().from(connectors).where(own(userId, id)).get() as ConnectorRow;
	}, WRITER);
}

/** Makes one real call with the typed key, and keeps it only if the service took it. */
export async function keyConnector(
	db: Database,
	userId: string,
	id: string,
	version: number,
	secret: string
): Promise<{ row: ConnectorRow; results: Sample[]; word: string }> {
	const asked = (): ConnectorRow => {
		const row = readConnector(db, userId, id);
		if (row === undefined || row.auth === 'none') throw new ConnectorRefused('gone');
		// The key goes only where the person said yes, as they last saw it.
		if (row.approvedAt === null || row.version !== version) {
			throw new ConnectorRefused('changed');
		}
		return row;
	};
	const row = asked();
	const word = row.example ?? row.name;
	const read = await search(specOf(row), secret, word);
	db.transaction((tx) => {
		asked();
		tx.update(connectors)
			.set({ secret: sealed(userId, id, secret), version: version + 1 })
			.where(own(userId, id))
			.run();
	}, WRITER);
	return {
		row: readConnector(db, userId, id) as ConnectorRow,
		results: samples(read),
		word
	};
}

/** Drops, key included, what can no longer be undone. */
export function purgeConnectors(db: Database): number {
	const due = lte(connectors.removedAt, new Date(Date.now() - UNDO_MS));
	return Number(db.delete(connectors).where(due).run().changes);
}

export function removeConnector(db: Database, userId: string, id: string): boolean {
	const removed = db
		.update(connectors)
		.set({ removedAt: new Date() })
		.where(own(userId, id))
		.run().changes;
	if (removed === 0) return false;
	setTimeout(() => purgeConnectors(db), UNDO_MS).unref();
	return true;
}

export function restoreConnector(db: Database, userId: string, id: string): ConnectorRow {
	purgeConnectors(db);
	const full = listConnectors(db, userId).length >= MAX_CONNECTORS;
	if (full && readConnector(db, userId, id) === undefined) throw new ConnectorRefused('count');
	db.update(connectors).set({ removedAt: null }).where(stored(userId, id)).run();
	const row = readConnector(db, userId, id);
	if (row === undefined) throw new ConnectorRefused('gone');
	return row;
}

/** The stored key goes along only when `spec` would send it where the person already did. */
export async function tryConnector(
	db: Database,
	userId: string,
	spec: ConnectorSpec,
	q: string,
	given: { id?: string; secret?: string | null } = {}
) {
	const row = given.id === undefined ? undefined : readConnector(db, userId, given.id);
	let secret = given.secret ?? null;
	if (
		(secret === null || secret === '') &&
		row?.secret != null &&
		row.approvedAt !== null &&
		sameDoor(row, spec)
	) {
		secret = open(row.secret, sealedFor(userId, row.id));
		if (secret === null) throw new PullFailed('auth');
	}
	return search(spec, secret, q);
}
