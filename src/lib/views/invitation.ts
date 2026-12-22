import type { Invitation } from '#lib/core/shared.ts';
import { share as words } from '#lib/i18n/share.ts';

/** Isolated: a stranger's right-to-left name can't turn the sentence around it. */
export function invitationText({ owner, table }: Invitation): string {
	return words.invites(owner, `\u2068${table || words.untitled}\u2069`);
}
