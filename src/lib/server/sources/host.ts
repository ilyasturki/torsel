import { DELETED } from '../../core/model.ts';
import type { RunResult, SourceHost } from '../agent/source-tools.ts';
import { SourceFailure } from '../agent/source-tools.ts';
import type { Database } from '../db/client.ts';
import {
	SourceRefused,
	createSource,
	patchSource,
	previewSource,
	splitKey,
	stopSource
} from './connect.ts';
import { PullFailed } from './fetch.ts';
import { authOf, runSource } from './run.ts';
import type { Limited } from './limits.ts';
import { overLimit } from './limits.ts';
import { readSource } from './store.ts';

function codeOf(error: unknown): unknown {
	if (error instanceof PullFailed) return new SourceFailure(error.problem);
	if (error instanceof SourceRefused) return new SourceFailure(error.reason);
	return error;
}

async function coded<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		throw codeOf(error);
	}
}

function within(kind: Limited, userId: string): void {
	if (overLimit(kind, userId)) throw new SourceFailure('busy');
}

/** The assistant's and MCP's way to link tables, as the account. */
export function sourceHost(db: Database, userId: string): SourceHost {
	return {
		preview: (input) =>
			coded(() => {
				within('preview', userId);
				return previewSource({ ...input, secret: null });
			}),
		connect: (request) =>
			coded(async () => {
				within('create', userId);
				const made = await createSource(db, userId, { ...request, secret: null });
				const run: RunResult = await runSource(db, userId, made.table);
				// Undone, the table is deleted; redone, these bring it back.
				const changes = made.changes
					.filter((change) => change.kind !== 'base')
					.map((change) => ({ ...change, set: { ...change.set, [DELETED]: null } }));
				return { table: made.table, base: made.base, changes, run };
			}),
		refresh: (table) =>
			coded(async () => {
				if (readSource(db, userId, table) === undefined) throw new SourceRefused('gone');
				within('refresh', userId);
				return runSource(db, userId, table);
			}),
		update: (table, patch) =>
			coded(async () => {
				const source = readSource(db, userId, table);
				if (source === undefined) throw new SourceRefused('gone');
				// A key only ever comes from the person, typed in the table's source, never from a conversation.
				if (patch.url !== undefined && splitKey(patch.url, authOf(source), null).secret !== null) {
					throw new SourceFailure('inline');
				}
				// Limited before the write, as the REST PATCH: a link saved but never read leaves a paused source asleep.
				if (patch.url !== undefined) within('refresh', userId);
				const same = (key: 'every' | 'missing'): boolean =>
					patch[key] === undefined || patch[key] === source[key];
				// Setting its schedule again is what wakes a paused source.
				const wakes =
					patch.every !== undefined &&
					patch.every !== 'manual' &&
					source.nextAt === null &&
					source.problem !== null;
				if (patch.url === undefined && !wakes && same('every') && same('missing')) {
					throw new SourceFailure('unchanged');
				}
				await patchSource(db, userId, table, patch);
				return patch.url === undefined ? null : runSource(db, userId, table);
			}),
		stop: (table) =>
			coded(async () => {
				if (readSource(db, userId, table) === undefined) throw new SourceRefused('gone');
				await stopSource(db, userId, table);
			})
	};
}
