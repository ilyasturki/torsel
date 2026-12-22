import { plural } from './locale.ts';
import { area } from './runtime.ts';

const en = {
	rows: (count: number, shown: string) => (count === 1 ? `${shown} row` : `${shown} rows`),
	sets: (count: number, shown: string) => (count === 1 ? `${shown} set` : `${shown} sets`),
	baseDeleted: (name: string) => `Base "${name}" deleted`,
	noTables: 'No tables yet. Drop a CSV here or paste cells.',
	noTablesApp: 'No tables yet.',
	signIn: 'Sign in',
	bases: 'Bases',
	deleteBaseTitle: (name: string) => `Delete “${name}”?`,
	deleteBaseBody: (count: number, shown: string) =>
		count === 0
			? 'It has no table.'
			: count === 1
				? 'Its 1 table goes with it.'
				: `Its ${shown} tables go with it.`,
	tableCount: (count: number, shown: string) =>
		count === 1 ? `${shown} table` : `${shown} tables`,
	newTableIn: (base: string) => `New table in ${base}`,
	table: 'Table',
	lastEntry: 'Last entry',
	lastFigure: 'Latest figure',
	trend: 'Trend',
	today: 'today',
	log: 'Log',
	logTo: (table: string) => `Log to ${table}`,
	over30: (change: string) => `${change} in 30 d`,
	since: (change: string, date: string) => `${change} since ${date}`,
	monthOf: (field: string, month: string) => `${field} in ${month}`,
	outOf: (value: string, goal: string) => `${value} of ${goal}`,
	lastDays: 'Last 7 days',
	trendRange: (from: string, to: string) => `Trend, ${from} to ${to}`,
	newTable: 'New table',
	importFile: 'Import',
	newBase: 'New base',
	basePlaceholder: 'Gym, Money, Reading',
	baseCreated: (name: string) => `Base "${name}" created`,
	renameBase: 'Rename base',
	baseRenamed: 'Base renamed',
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
	sets: (count, shown) => plural('fr', count, { one: `${shown} série`, other: `${shown} séries` }),
	baseDeleted: (name) => `Base « ${name} » supprimée`,
	noTables: 'Aucune table. Dépose un CSV ici ou colle des cellules.',
	noTablesApp: 'Aucune table.',
	signIn: 'Se connecter',
	bases: 'Bases',
	deleteBaseTitle: (name) => `Supprimer « ${name} » ?`,
	deleteBaseBody: (count, shown) =>
		count === 0
			? 'Elle ne contient aucune table.'
			: count === 1
				? 'Sa table sera supprimée avec elle.'
				: `Ses ${shown} tables seront supprimées avec elle.`,
	tableCount: (count, shown) =>
		plural('fr', count, { one: `${shown} table`, other: `${shown} tables` }),
	newTableIn: (base) => `Nouvelle table dans ${base}`,
	table: 'Table',
	lastEntry: 'Dernière saisie',
	lastFigure: 'Dernier chiffre',
	trend: 'Évolution',
	today: 'aujourd’hui',
	log: 'Noter',
	logTo: (table) => `Noter dans ${table}`,
	over30: (change) => `${change} en 30 j`,
	since: (change, date) => `${change} depuis le ${date}`,
	monthOf: (field, month) => `${field} en ${month}`,
	outOf: (value, goal) => `${value} sur ${goal}`,
	lastDays: '7 derniers jours',
	trendRange: (from, to) => `Évolution, ${from} à ${to}`,
	newTable: 'Nouvelle table',
	importFile: 'Importer',
	newBase: 'Nouvelle base',
	basePlaceholder: 'Sport, Argent, Lecture',
	baseCreated: (name) => `Base « ${name} » créée`,
	renameBase: 'Renommer la base',
	baseRenamed: 'Base renommée',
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
