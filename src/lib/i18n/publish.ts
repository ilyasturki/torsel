import { area } from './runtime.ts';

const en = {
	unpublish: 'Unpublish',
	unpublished: (view: string) => `${view} unpublished`,
	failed: 'Couldn’t reach the server',
	madeWith: 'Made with Torsel',
	gone: 'This link no longer works',
	goneWhy: 'Its owner stopped sharing it.',
	toTorsel: 'Go to Torsel',
	loadFailed: 'Couldn’t load this page',
	unavailable: 'This page is unavailable',
	noSuchLink: 'no such link',
	noSuchView: 'nothing to publish there'
};

const fr: typeof en = {
	unpublish: 'Retirer du web',
	unpublished: (view) => `« ${view} » retiré du web`,
	failed: 'Serveur injoignable',
	madeWith: 'Fait avec Torsel',
	gone: 'Ce lien ne fonctionne plus',
	goneWhy: 'Son auteur ne le partage plus.',
	toTorsel: 'Aller sur Torsel',
	loadFailed: 'Impossible de charger cette page',
	unavailable: 'Page indisponible',
	noSuchLink: 'lien introuvable',
	noSuchView: 'rien à publier ici'
};

export default { en, fr };

export const publish = area({ en, fr });
