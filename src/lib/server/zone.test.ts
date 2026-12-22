import { describe, expect, it } from 'vitest';

import { reading } from '../core/conditions.ts';
import { wallClock } from '../core/zone.ts';
import { todayIso } from '../core/values.ts';
import { createUser } from './auth/accounts.ts';
import { createDatabase } from './db/client.ts';
import { runMigrations } from './db/migrate.ts';
import { sqlPool } from './sql/pool.ts';
import { inZone, rememberZone, zoneOf } from './zone.ts';

describe('the person’s day', () => {
	it('reads the wall clock of their zone, and a query’s TODAY() with it', async () => {
		const at = new Date('2026-03-10T23:30:00Z');
		expect(todayIso(wallClock('Pacific/Auckland', at))).toBe('2026-03-11');
		expect(todayIso(wallClock('America/Los_Angeles', at))).toBe('2026-03-10');

		// 26 hours apart: the two never share a day.
		const days = await Promise.all(
			['Pacific/Kiritimati', 'Etc/GMT+12'].map((zone) =>
				inZone(zone, async () => {
					const page = await sqlPool.run([], 'none', {
						kind: 'query',
						sql: 'select TODAY()',
						offset: 0
					});
					expect(page.rows[0][0]).toBe(todayIso(wallClock(zone)));
					return page.rows[0][0];
				})
			)
		);
		expect(days[0]).not.toBe(days[1]);
	});

	it('dates a filter’s today on it too, outside the query workers', () => {
		for (const zone of ['Pacific/Kiritimati', 'Etc/GMT+12']) {
			expect(inZone(zone, () => reading(String).today)).toBe(todayIso(wallClock(zone)));
		}
	});

	it('keeps the latest zone the app sent, when it names one', async () => {
		const db = createDatabase(':memory:');
		runMigrations(db);
		const user = await createUser(db, 'me@example.com', 'correct horse');
		const seen = () => ({ ...user, timeZone: zoneOf(db, user.id) });

		expect(rememberZone(db, seen(), null)).toBeNull();
		expect(rememberZone(db, seen(), 'Europe/Paris')).toBe('Europe/Paris');
		expect(rememberZone(db, seen(), '+01:00')).toBe('Europe/Paris');
		expect(rememberZone(db, seen(), 'Mars/Olympus')).toBe('Europe/Paris');
		expect(rememberZone(db, seen(), null)).toBe('Europe/Paris');
		expect(zoneOf(db, user.id)).toBe('Europe/Paris');
	});
});
