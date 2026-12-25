import type { Database } from '../db/client.ts';
import { loadReached, loadWorkspace, writeChanges } from '../db/records.ts';
import { serially } from '../db/serial.ts';
import { sourceHost } from '../sources/host.ts';
import type { Workspace } from '../../core/workspace.ts';
import type { SourceHost } from './source-tools.ts';

export type TurnSources = {
	host: SourceHost;
	/** Brings into the turn's workspace what the server wrote since the last call: true when it wrote. */
	catchUp(): true | undefined;
};

/** The source host of an assistant's turn, which works on one workspace loaded when it starts. */
export function turnSources(db: Database, userId: string, ws: Workspace): TurnSources {
	const host = sourceHost(db, userId);
	const written = new Map<string, 'made' | 'refreshed'>();

	/** A space made in this very reply is still on its way to the device that sends it here. */
	async function storeSpace(id: string | undefined): Promise<void> {
		const space = id === undefined ? undefined : ws.live(id);
		if (space?.kind !== 'base') return;
		await serially(userId, async () => {
			const stored = loadWorkspace(db, userId);
			if (stored.get(space.id) !== undefined) return;
			const { kind, base, parent, data } = space;
			writeChanges(db, { user: userId, path: 'assistant' }, stored, [
				{ id: space.id, kind, base, parent, set: data }
			]);
		});
	}

	return {
		host: {
			...host,
			async connect(request) {
				await storeSpace(request.base ?? ws.bases()[0]?.id);
				const made = await host.connect(request);
				written.set(made.table, 'made');
				return made;
			},
			async refresh(table) {
				const run = await host.refresh(table);
				written.set(table, 'refreshed');
				return run;
			}
		},
		catchUp() {
			if (written.size === 0) return undefined;
			const stored = loadReached(db, userId, () => written.keys());
			for (const rec of stored.records.values()) {
				const how = written.get(rec.id) ?? written.get(rec.parent);
				// The card's changes were stamped after the sync that filled the new table: the stored ones win.
				if (how === 'made') ws.replace(rec);
				else if (how !== undefined || (rec.kind === 'base' && ws.get(rec.id) === undefined)) {
					ws.put(rec);
				}
			}
			written.clear();
			return true;
		}
	};
}
