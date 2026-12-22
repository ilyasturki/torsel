import { randomBytes } from 'node:crypto';

import type { ImageType } from '../../core/images.ts';

export const TICKET_SECONDS = 5 * 60;
const PER_ACCOUNT = 20;

export type Ticket = { userId: string; baseId: string; size: number; type: ImageType };

const open = new Map<string, Ticket & { expires: number }>();

/** The secret half of an upload address: one upload of that size and type into that base. */
export function issueTicket(ticket: Ticket): string {
	for (const [key, held] of open) {
		if (held.expires <= Date.now()) open.delete(key);
	}
	const mine = [...open].filter(([, held]) => held.userId === ticket.userId);
	for (const [key] of mine.slice(0, Math.max(0, mine.length - PER_ACCOUNT + 1))) {
		open.delete(key);
	}
	const secret = randomBytes(32).toString('base64url');
	open.set(secret, { ...ticket, expires: Date.now() + TICKET_SECONDS * 1000 });
	return secret;
}

/** Spent by this read, whatever becomes of the upload. */
export function redeemTicket(secret: string): Ticket | null {
	const held = open.get(secret);
	open.delete(secret);
	return held === undefined || held.expires <= Date.now() ? null : held;
}
