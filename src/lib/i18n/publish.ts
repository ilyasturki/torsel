import { area } from './runtime.ts';

const en = {
	publish: 'Publish to web',
	publishNow: 'Publish',
	who: 'Anyone with the link sees this page, read only.',
	link: 'Link',
	copyLink: 'Copy link',
	linkCopied: 'Link copied',
	published: (view: string) => `${view} published`,
	unpublish: 'Unpublish',
	unpublished: (view: string) => `${view} unpublished`,
	notSynced: 'This isn’t synced yet',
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
	publish: 'Publier sur le web',
	publishNow: 'Publier',
	who: 'Toute personne qui a le lien voit cette page, sans pouvoir la modifier.',
	link: 'Lien',
	copyLink: 'Copier le lien',
	linkCopied: 'Lien copié',
	published: (view) => `« ${view} » publié sur le web`,
	unpublish: 'Retirer du web',
	unpublished: (view) => `« ${view} » retiré du web`,
	notSynced: 'Pas encore synchronisé',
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
