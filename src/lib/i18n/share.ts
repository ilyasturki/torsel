import { area } from './runtime.ts';

const en = {
	notSynced: 'Not synced yet. Try again once you are online.',
	refused: {
		self: 'This is your own address.',
		crossing: 'A table with link fields can’t be shared yet.',
		many: 'A table can be shared with 50 people at most.'
	}
};

const fr: typeof en = {
	notSynced: 'Pas encore synchronisée. Réessaie une fois en ligne.',
	refused: {
		self: 'C’est ta propre adresse.',
		crossing: 'Une table avec des champs lien ne peut pas encore être partagée.',
		many: 'Une table se partage avec 50 personnes au plus.'
	}
};

export default { en, fr };

export const share = area({ en, fr });
