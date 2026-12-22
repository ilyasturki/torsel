import { error, json } from '@sveltejs/kit';

import { storageLimit } from '#lib/server/config.ts';
import { getDatabase } from '#lib/server/db/client.ts';
import { mediaType } from '#lib/server/http/body.ts';
import { IngestFailed, storeImage } from '#lib/server/images/ingest.ts';
import { withoutLocation } from '#lib/server/images/location.ts';
import { sniffImage } from '#lib/server/images/sniff.ts';
import { redeemTicket } from '#lib/server/images/tickets.ts';

import type { RequestHandler } from './$types';

/** The bytes of one photo, at the address add_photo gave: the ticket in it is the whole credential. */
export const PUT: RequestHandler = async ({ url, request }) => {
	const ticket = redeemTicket(url.searchParams.get('ticket') ?? '');
	if (ticket === null) {
		error(410, 'this upload address is used or expired; call add_photo again');
	}
	if (mediaType(request) !== ticket.type) {
		error(415, `send it with content-type ${ticket.type}`);
	}
	const bytes = Buffer.from(await request.arrayBuffer());
	if (bytes.length !== ticket.size) {
		error(400, `expected ${ticket.size} bytes, got ${bytes.length}; call add_photo again`);
	}
	if (sniffImage(bytes)?.type !== ticket.type) {
		error(415, `these bytes are not a ${ticket.type} image`);
	}
	try {
		const { userId, baseId } = ticket;
		const ref = storeImage(getDatabase(), userId, baseId, withoutLocation(bytes), storageLimit());
		return json({ id: ref.id, w: ref.w, h: ref.h, size: ref.size });
	} catch (thrown) {
		if (!(thrown instanceof IngestFailed)) throw thrown;
		error(thrown.problem === 'full' ? 507 : 422, `not stored: ${thrown.problem}`);
	}
};
