import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { computeRecords, reachedTables, tablesRead } from '../../core/sql.ts';
import type { Workspace } from '../../core/workspace.ts';
import { publish as words } from '../../i18n/publish.ts';
import type { Database } from '../db/client.ts';
import type { Publication } from '../db/schema.ts';
import { loadReached } from '../db/records.ts';
import { syncCounters } from '../db/schema.ts';
import { INTERRUPTED } from '../../core/patience.ts';
import { SqlRefusal, sqlPool } from '../sql/pool.ts';
import { inZone, zoneOf } from '../zone.ts';
import type { Built, Compute } from './payload.ts';
import { buildPublished, filterFormulas } from './payload.ts';
import { findPublication, publishableView } from './store.ts';

export type Served = Built & { userId: string; baseId: string };

// One page load asks for the payload, then for each image: they share one build, until the owner's records move.
const HELD = 200;

// A build also holds what its chart compares with around one day, so it does not outlive the day.
const held = new Map<
	string,
	{ userId: string; seq: number; day: string; served: Promise<Served | null> }
>();

function seqOf(db: Database, userId: string): number {
	return (
		db
			.select({ next: syncCounters.nextSeq })
			.from(syncCounters)
			.where(eq(syncCounters.userId, userId))
			.get()?.next ?? 0
	);
}

/** The view's table, and those its filters' formulas read, which another space may hold. */
function tablesOf(ws: Workspace, viewId: string, table: string): string[] {
	const formulas = filterFormulas(ws.view(viewId)?.config ?? {});
	return [table, ...formulas.flatMap((stored) => [...tablesRead(ws, table, stored)])];
}

function poolFor(ws: Workspace, baseId: string, tables: string[]): Compute {
	const records = computeRecords(ws, baseId, tables);
	return {
		computed: async (table) =>
			new Map(await sqlPool.run(records, baseId, { kind: 'computed', table })),
		formula: async (table, stored) =>
			new Map(await sqlPool.run(records, baseId, { kind: 'formula-values', table, stored })),
		chart: (table, config, only) =>
			sqlPool.run(records, baseId, { kind: 'chart', table, config, only }),
		spans: (table, config, ranges, only) =>
			sqlPool.run(records, baseId, { kind: 'spans', table, config, ranges, only })
	};
}

async function build(db: Database, publication: Publication): Promise<Served | null> {
	const view = publishableView(db, publication.userId, publication.viewId);
	if (view === undefined) return null;
	const spaceOf = (ws: Workspace): string => ws.table(view.parent)?.space ?? view.base;
	const ws = loadReached(db, publication.userId, (shape) =>
		reachedTables(shape, spaceOf(shape), tablesOf(shape, view.id, view.parent))
	);
	const built = await inZone(zoneOf(db, publication.userId), () =>
		buildPublished(ws, view.id, poolFor(ws, spaceOf(ws), tablesOf(ws, view.id, view.parent)))
	).catch((thrown: unknown) => {
		// Nothing is shown rather than the filter ignored: it may be what hides rows.
		if (thrown instanceof SqlRefusal && thrown.message === INTERRUPTED) {
			error(503, words.unavailable);
		}
		throw thrown;
	});
	return built === null ? null : { ...built, userId: publication.userId, baseId: view.base };
}

export function served(db: Database, token: string): Promise<Served | null> {
	const hit = held.get(token);
	const day = new Date().toISOString().slice(0, 10);
	if (hit !== undefined && hit.day === day && hit.seq === seqOf(db, hit.userId)) return hit.served;

	const publication = findPublication(db, token);
	if (publication === undefined) {
		held.delete(token);
		return Promise.resolve(null);
	}
	const seq = seqOf(db, publication.userId);
	const served = build(db, publication);
	held.delete(token);
	while (held.size >= HELD) {
		const oldest = held.keys().next().value;
		if (oldest === undefined) break;
		held.delete(oldest);
	}
	held.set(token, { userId: publication.userId, seq, day, served });
	served.catch(() => {
		if (held.get(token)?.served === served) held.delete(token);
	});
	return served;
}

/** An unpublished link stops at once, not when its build goes stale. */
export function forget(token: string): void {
	held.delete(token);
}
