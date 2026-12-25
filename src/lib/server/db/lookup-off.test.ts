import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { NO_LOOKUP, storedOff } from '../../core/lookup.ts';
import type { Rec, Value } from '../../core/model.ts';
import { createUser } from '../auth/accounts.ts';
import { createDatabase } from './client.ts';
import { migrationsFolder } from './config.ts';
import { runMigrations } from './migrate.ts';
import { records, syncCounters } from './schema.ts';

const field = (id: string, data: Record<string, Value>): Rec => ({
	id,
	kind: 'field',
	base: 'b_home',
	parent: 't_trips',
	data,
	clocks: Object.fromEntries(Object.keys(data).map((key) => [key, '0mvxwzguo.0001.xq61ig']))
});

it('turns a stored null into a switch-off once, as a device does, and sends it again', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'torsel-off-'));
	for (const name of readdirSync(migrationsFolder).filter((name) => !name.endsWith('lookup_off'))) {
		cpSync(join(migrationsFolder, name), join(dir, name), { recursive: true });
	}
	const db = createDatabase(':memory:');
	runMigrations(db, dir);
	const user = await createUser(db, 'off@e2e.test', 'correct horse battery');
	const off = field('f_off', { name: 'Adresse', type: 'text', lookup: null });
	const kept = [
		field('f_never', { name: 'Rue', type: 'text' }),
		field('f_set', { name: 'Name', type: 'text', lookup: { provider: 'places', map: {} } })
	];
	for (const [seq, record] of [off, ...kept].entries()) {
		db.insert(records)
			.values({ userId: user.id, id: record.id, baseId: record.base, seq, record })
			.run();
	}
	db.update(syncCounters).set({ nextSeq: 3 }).where(eq(syncCounters.userId, user.id)).run();

	runMigrations(db);
	rmSync(dir, { recursive: true, force: true });

	const held = db.select().from(records).all();
	const by = (id: string) => held.find((row) => row.id === id)!;
	expect(by('f_off').record).toEqual(storedOff(off));
	expect(by('f_off').record.data.lookup).toEqual(NO_LOOKUP);
	expect(by('f_off').seq).toBe(3);
	expect(kept.map((rec) => by(rec.id).record)).toEqual(kept);
	expect(db.select().from(syncCounters).all()[0]?.nextSeq).toBe(4);
});
