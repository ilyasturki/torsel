import { area } from './runtime.ts';

const en = {
	title: 'Connections',
	add: 'Add a connection',
	name: 'Name',
	url: 'Search address',
	items: 'Results',
	itemsAuto: 'Longest list',
	result: 'Result name',
	second: 'Second line',
	values: 'Values',
	value: 'Value',
	path: 'Path',
	addValue: 'Add a value',
	removeValue: 'Remove the value',
	types: {
		text: 'Text',
		number: 'Number',
		date: 'Date',
		url: 'Link',
		choice: 'Choice',
		choices: 'Choices'
	},
	keyKind: 'Key',
	kinds: { none: 'None', header: 'Header', query: 'In the address', bearer: 'Bearer token' },
	keyName: 'Key name',
	key: 'Key',
	keyKept: (hint: string) => `Kept, ends in ${hint}`,
	keyKeptShort: 'Kept',
	word: 'Word to try',
	test: 'Try',
	approve: 'Approve',
	approved: 'Approved',
	waiting: 'To approve',
	remove: 'Remove',
	removed: 'Removed',
	chooseAgain: 'Choose again',
	edit: 'Edit',
	save: 'Save',
	sends: 'Sends',
	nothing: 'No result',
	refused: {
		url: 'An https address with {{query}} after the site name',
		inline: 'Leave the key out of the address',
		auth: 'This key name is not allowed',
		names: 'Two values share a name',
		key: 'This service needs its key',
		count: 'Too many connections',
		gone: 'This connection is gone',
		changed: 'It changed meanwhile: look again'
	}
};

const fr: typeof en = {
	title: 'Connexions',
	add: 'Ajouter une connexion',
	name: 'Nom',
	url: 'Adresse de recherche',
	items: 'Résultats',
	itemsAuto: 'La plus longue liste',
	result: 'Nom du résultat',
	second: 'Deuxième ligne',
	values: 'Valeurs',
	value: 'Valeur',
	path: 'Chemin',
	addValue: 'Ajouter une valeur',
	removeValue: 'Retirer la valeur',
	types: {
		text: 'Texte',
		number: 'Nombre',
		date: 'Date',
		url: 'Lien',
		choice: 'Choix',
		choices: 'Choix multiples'
	},
	keyKind: 'Clé',
	kinds: { none: 'Aucune', header: 'En-tête', query: 'Dans l’adresse', bearer: 'Jeton Bearer' },
	keyName: 'Nom de la clé',
	key: 'Clé',
	keyKept: (hint) => `Gardée, finit par ${hint}`,
	keyKeptShort: 'Gardée',
	word: 'Mot à essayer',
	test: 'Essayer',
	approve: 'Approuver',
	approved: 'Approuvée',
	waiting: 'À approuver',
	remove: 'Retirer',
	removed: 'Retirée',
	chooseAgain: 'Choisir à nouveau',
	edit: 'Modifier',
	save: 'Enregistrer',
	sends: 'Envoie',
	nothing: 'Aucun résultat',
	refused: {
		url: 'Une adresse https avec {{query}} après le nom du site',
		inline: 'Retire la clé de l’adresse',
		auth: 'Ce nom de clé est refusé',
		names: 'Deux valeurs ont le même nom',
		key: 'Ce service demande sa clé',
		count: 'Trop de connexions',
		gone: 'Cette connexion n’existe plus',
		changed: 'Elle a changé entre-temps : relis-la'
	}
};

export default { en, fr };

export const connections = area({ en, fr });
