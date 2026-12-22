import { afterEach, expect, it, vi } from 'vitest';

import { TICKET_SECONDS, issueTicket, redeemTicket } from './tickets.ts';

const ticket = { userId: 'u_1', baseId: 'b_1', size: 10, type: 'image/png' as const };

afterEach(() => vi.useRealTimers());

it('takes a ticket once, and not after its time', () => {
	const secret = issueTicket(ticket);

	expect(redeemTicket(secret)).toMatchObject(ticket);
	expect(redeemTicket(secret)).toBeNull();
	expect(redeemTicket('')).toBeNull();

	vi.useFakeTimers();
	const late = issueTicket(ticket);
	vi.advanceTimersByTime(TICKET_SECONDS * 1000);
	expect(redeemTicket(late)).toBeNull();
});

it('keeps only the latest tickets of an account, leaving another account its own', () => {
	const other = issueTicket({ ...ticket, userId: 'u_2' });
	const mine = Array.from({ length: 21 }, () => issueTicket(ticket));

	expect(redeemTicket(mine[0])).toBeNull();
	expect(redeemTicket(mine[20])).not.toBeNull();
	expect(redeemTicket(other)).not.toBeNull();
});
