import { AsyncLocalStorage } from 'node:async_hooks';
import { eq } from 'drizzle-orm';

import { isZoneName, wallClock, zoneFrom } from '../core/zone.ts';
import type { Database } from './db/client.ts';
import type { User } from './db/schema.ts';
import { users } from './db/schema.ts';

const store = new AsyncLocalStorage<string | null>();
zoneFrom(currentZone);

/** Runs `run` on the clock of someone in `zone`, the server's when null. */
export function inZone<T>(zone: string | null, run: () => T): T {
	return store.run(zone, run);
}

export function currentZone(): string | null {
	return store.getStore() ?? null;
}

export function personNow(): Date {
	return wallClock(currentZone());
}

export function zoneOf(db: Database, userId: string): string | null {
	const row = db.select({ zone: users.timeZone }).from(users).where(eq(users.id, userId)).get();
	return row?.zone ?? null;
}

/** Stores the zone the person's app sent, and gives the one to use. */
export function rememberZone(db: Database, user: User, sent: string | null): string | null {
	if (sent === null || !isZoneName(sent)) return user.timeZone;
	if (sent !== user.timeZone) {
		db.update(users).set({ timeZone: sent }).where(eq(users.id, user.id)).run();
	}
	return sent;
}
