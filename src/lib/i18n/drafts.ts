import { area } from './runtime.ts';

const en = {
	youTyped: (text: string) => `You typed "${text}"`,
	youCleared: 'You had cleared it',
	replace: 'Replace',
	ignore: 'Dismiss'
};

const fr: typeof en = {
	youTyped: (text) => `Tu avais tapé « ${text} »`,
	youCleared: 'Tu l’avais vidé',
	replace: 'Remplacer',
	ignore: 'Ignorer'
};

export default { en, fr };

export const drafts = area({ en, fr });
