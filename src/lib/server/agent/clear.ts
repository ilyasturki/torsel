import { eq } from 'drizzle-orm';

import type { LinkMode } from '../../core/links.ts';
import type { Workspace } from '../../core/workspace.ts';
import type { Database } from '../db/client.ts';
import { sources, users } from '../db/schema.ts';
import type { Judge } from './judge.ts';
import { questioned } from './outbound.ts';
import type { ToolContext } from './toolkit.ts';
import { heldBy, weigh } from './weigh.ts';

export function linkMode(db: Database, userId: string): LinkMode {
	return (
		db.select({ links: users.links }).from(users).where(eq(users.id, userId)).get()?.links ?? 'ask'
	);
}

/** Lets through what is plainly harmless among addresses nobody wrote or accepted, for an account that wants no click for those. */
export function clearFor(
	db: Database,
	userId: string,
	ws: Workspace,
	judge: (...asked: Parameters<Judge>) => Promise<Set<string> | null>
): NonNullable<ToolContext['clear']> {
	return async (doing, urls) => {
		if (linkMode(db, userId) === 'ask') return new Set();
		const email = db.select({ email: users.email }).from(users).where(eq(users.id, userId)).get();
		const links = db
			.select({ url: sources.url })
			.from(sources)
			.where(eq(sources.userId, userId))
			.all();
		const held = heldBy(
			ws,
			email?.email,
			links.map(({ url }) => url)
		);
		const asked = questioned(db, userId);
		const safe = new Set<string>();
		const doubtful: string[] = [];
		for (const url of urls) {
			const said = asked(url) ? 'ask' : weigh(url, held);
			if (said === 'safe') safe.add(url);
			if (said === 'doubt') doubtful.push(url);
		}
		if (doubtful.length === 0) return safe;
		const judged = await judge(doing, doubtful);
		return judged && safe.union(judged);
	};
}
