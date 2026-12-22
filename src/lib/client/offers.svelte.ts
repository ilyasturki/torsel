import type { Value } from '../core/model.ts';
import { draftKeys, dropDraft, readDraft, writeDraft } from './drafts.ts';

/** Typed over a value that has changed since: kept beside the newer one until taken or set aside. */
export type Offer = { text: string; value?: Value };

let revision = $state(0);

const keyOf = (scope: string, field: string): string => `offer.${scope}.${field}`;

export function offerOf(scope: string, field: string): Offer | null {
	void revision;
	return readDraft<Offer>(keyOf(scope, field));
}

export function offersHeld(): { scope: string; field: string }[] {
	void revision;
	// A published table is drawn on the server too.
	if (typeof localStorage === 'undefined') return [];
	return draftKeys('offer.').map((key) => {
		const [, scope, field] = key.split('.');
		return { scope, field };
	});
}

export function holdOffer(scope: string, field: string, offer: Offer): void {
	writeDraft(keyOf(scope, field), offer);
	revision += 1;
}

export function dropOffer(scope: string, field: string): void {
	dropDraft(keyOf(scope, field));
	revision += 1;
}
