import { plural } from './locale.ts';
import { area } from './runtime.ts';

const en = {
	rows: (count: number, shown: string) => (count === 1 ? `${shown} row` : `${shown} rows`),
	noTables: 'No tables yet. Drop a CSV here or paste cells.',
	noTablesApp: 'No tables yet.',
	signIn: 'Sign in',
	accountAsks: 'With an account, ask in your own words and find your tables on every device.',
	accountFinds: 'With an account, find your tables on every device.',
	spaces: 'Spaces',
	newSpace: 'New space',
	spaceName: 'Space name',
	spacePlaceholder: 'Health, Money…',
	renameSpace: 'Rename space',
	deleteSpaceTitle: (name: string) => `Delete “${name}”?`,
	deleteSpaceBody: (count: number, shown: string) =>
		count === 0
			? 'It has no table.'
			: count === 1
				? 'Its 1 table goes with it.'
				: `Its ${shown} tables go with it.`,
	deleteSpaceRead: (count: number, shown: string) =>
		count === 1
			? '1 field in another space uses its data.'
			: `${shown} fields in other spaces use its data.`,
	moveUp: 'Move up',
	moveDown: 'Move down',
	moveLeft: 'Move left',
	moveRight: 'Move right',
	moveTo: 'Move to…',
	moveToSpace: (space: string) => `Move to ${space}`,
	moveTitle: (name: string) => `Move “${name}” to`,
	tableCount: (count: number, shown: string) =>
		count === 1 ? `${shown} table` : `${shown} tables`,
	today: 'today',
	yesterday: 'yesterday',
	inMonth: (month: string) => `in ${month}`,
	standing: 'Where it stands',
	lastRow: 'Last row',
	table: 'Table',
	newTable: 'New table',
	importFile: 'Import a file',
	removeExamples: 'Remove these examples',
	examplesRemoved: 'Examples removed',
	notFound: 'Nothing at this address',
	screenBroke: 'Something broke on this screen',
	backToTables: 'Back to your tables',
	pageMissing: 'This page does not exist',
	pageBroke: 'Something broke on our side',
	pageMissingBody: 'The link may be old, or the address has a typo. Your data is not affected.',
	pageBrokeBody:
		'The error is ours, not yours. Your data is safe on this device. Try again in a moment.',
	torselHome: 'Torsel home',
	openTorsel: 'Open Torsel',
	backHome: 'Back to the home page'
};

const fr: typeof en = {
	rows: (count, shown) => plural('fr', count, { one: `${shown} ligne`, other: `${shown} lignes` }),
	noTables: 'Aucune table. Dépose un CSV ici ou colle des cellules.',
	noTablesApp: 'Aucune table.',
	signIn: 'Se connecter',
	accountAsks:
		'Avec un compte, demande avec tes mots et retrouve tes tables sur tous tes appareils.',
	accountFinds: 'Avec un compte, retrouve tes tables sur tous tes appareils.',
	spaces: 'Espaces',
	newSpace: 'Nouvel espace',
	spaceName: 'Nom de l’espace',
	spacePlaceholder: 'Santé, Argent…',
	renameSpace: 'Renommer l’espace',
	deleteSpaceTitle: (name) => `Supprimer « ${name} » ?`,
	deleteSpaceBody: (count, shown) =>
		count === 0
			? 'Il ne contient aucune table.'
			: count === 1
				? 'Sa table sera supprimée avec lui.'
				: `Ses ${shown} tables seront supprimées avec lui.`,
	deleteSpaceRead: (count, shown) =>
		count === 1
			? '1 champ d’un autre espace utilise ses données.'
			: `${shown} champs d’autres espaces utilisent ses données.`,
	moveUp: 'Monter',
	moveDown: 'Descendre',
	moveLeft: 'Déplacer à gauche',
	moveRight: 'Déplacer à droite',
	moveTo: 'Déplacer vers…',
	moveToSpace: (space) => `Déplacer vers ${space}`,
	moveTitle: (name) => `Déplacer « ${name} » vers`,
	tableCount: (count, shown) =>
		plural('fr', count, { one: `${shown} table`, other: `${shown} tables` }),
	today: 'aujourd’hui',
	yesterday: 'hier',
	inMonth: (month) => `en ${month}`,
	standing: 'Où ça en est',
	lastRow: 'Dernière ligne',
	table: 'Table',
	newTable: 'Nouvelle table',
	importFile: 'Importer un fichier',
	removeExamples: 'Retirer ces exemples',
	examplesRemoved: 'Exemples retirés',
	notFound: 'Rien à cette adresse',
	screenBroke: 'Cet écran a planté',
	backToTables: 'Retour à tes tables',
	pageMissing: 'Cette page n’existe pas',
	pageBroke: 'Quelque chose a cassé de notre côté',
	pageMissingBody:
		'Le lien est peut-être ancien, ou l’adresse contient une faute de frappe. Tes données ne sont pas touchées.',
	pageBrokeBody:
		'L’erreur vient de nous, pas de toi. Tes données sont en sécurité sur cet appareil. Réessaie dans un instant.',
	torselHome: 'Accueil de Torsel',
	openTorsel: 'Ouvrir Torsel',
	backHome: 'Retour à l’accueil'
};

export default { en, fr };

export const home = area({ en, fr });
