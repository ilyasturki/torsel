import { area } from './runtime.ts';

const en = {
	title: 'Connections',
	connect: 'Connect an API',
	connectDraft: 'Connect Torsel to ',
	keySaved: 'Key saved',
	keyMissing: 'Your key is missing',
	addKey: 'Add the key',
	changeKey: 'Change the key',
	yourKey: 'Your key',
	keyGoes: (host: string) => `Your key goes to ${host}`,
	check: 'Check',
	keyWorks: 'Your key works',
	answered: (word: string) => `For “${word}”, the service answers:`,
	done: 'Done',
	test: 'Try',
	approve: 'Approve',
	approved: 'Approved',
	waiting: 'To approve',
	remove: 'Remove',
	removed: 'Removed',
	chooseAgain: 'Choose again',
	sends: (host: string, keyed: boolean) =>
		`What you type in the field goes to ${host}${keyed ? ', with your key' : ''}.`,
	along: (values: string) => `Always sent along: ${values}`,
	changes: 'This changes a service already connected.',
	asks: (address: string, posted: boolean, key: 'saved' | 'own' | null) =>
		`From now on, what you type is ${posted ? 'sent to' : 'looked up at'} ${address}${key === null ? '' : key === 'saved' ? ', with your saved key' : ', with your key'}.`,
	noResult: (word: string) =>
		`For “${word}”, the service answered without any result. Your key may be wrong.`,
	problems: {
		auth: 'The service refuses this key',
		silent: 'The service doesn’t answer',
		unread: 'The service answers, but not as expected'
	},
	refused: {
		url: 'An https address with {{query}} after the site name',
		inline: 'Leave the key out of the address',
		auth: 'This key name is not allowed',
		body: 'The body has to be JSON with {{query}} in it',
		names: 'Two values share a name',
		count: 'Too many connections',
		gone: 'This connection is gone',
		changed: 'It changed meanwhile: look again'
	}
};

const fr: typeof en = {
	title: 'Connexions',
	connect: 'Brancher une API',
	connectDraft: 'Connecte Torsel à ',
	keySaved: 'Clé enregistrée',
	keyMissing: 'Il manque ta clé',
	addKey: 'Ajouter la clé',
	changeKey: 'Changer la clé',
	yourKey: 'Ta clé',
	keyGoes: (host) => `Ta clé part chez ${host}`,
	check: 'Vérifier',
	keyWorks: 'Ta clé marche',
	answered: (word) => `Pour « ${word} », le service répond :`,
	done: 'Terminé',
	test: 'Essayer',
	approve: 'Approuver',
	approved: 'Approuvée',
	waiting: 'À approuver',
	remove: 'Retirer',
	removed: 'Retirée',
	chooseAgain: 'Choisir à nouveau',
	sends: (host, keyed) =>
		`Ce que tu tapes dans le champ part chez ${host}${keyed ? ', avec ta clé' : ''}.`,
	along: (values) => `Toujours envoyé avec : ${values}`,
	noResult: (word) =>
		`Pour « ${word} », le service a répondu sans aucun résultat. Ta clé est peut-être fausse.`,
	changes: 'Modifie un service déjà branché.',
	asks: (address, posted, key) =>
		`Désormais, ce que tu tapes est ${posted ? 'envoyé à' : 'cherché sur'} ${address}${key === null ? '' : key === 'saved' ? ', avec ta clé enregistrée' : ', avec ta clé'}.`,
	problems: {
		auth: 'Le service refuse cette clé',
		silent: 'Le service ne répond pas',
		unread: 'Le service répond, mais pas comme attendu'
	},
	refused: {
		url: 'Une adresse https avec {{query}} après le nom du site',
		inline: 'Retire la clé de l’adresse',
		auth: 'Ce nom de clé est refusé',
		body: 'Le corps doit être du JSON avec {{query}} dedans',
		names: 'Deux valeurs ont le même nom',
		count: 'Trop de connexions',
		gone: 'Cette connexion n’existe plus',
		changed: 'Elle a changé entre-temps : relis-la'
	}
};

export default { en, fr };

export const connections = area({ en, fr });
