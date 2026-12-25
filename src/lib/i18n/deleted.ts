import { plural } from './locale.ts';
import { area } from './runtime.ts';

const en = {
	title: 'Recently deleted',
	details: (kind: 'base' | 'table', count: number, shown: string, date: string) =>
		kind === 'base'
			? `Space, ${plural('en', count, { one: `${shown} table`, other: `${shown} tables` })}, deleted ${date}`
			: `Table, ${plural('en', count, { one: `${shown} row`, other: `${shown} rows` })}, deleted ${date}`,
	rows: (count: number, shown: string) =>
		plural('en', count, { one: `${shown} row`, other: `${shown} rows` }),
	byGuest: (table: string, person: string, date: string) =>
		`${table}, deleted by ${person} on ${date}`,
	rowsRestored: (count: number) =>
		plural('en', count, { one: 'Row restored', other: 'Rows restored' }),
	thread: (until: string) => `Thread, kept until ${until}`,
	restore: 'Restore',
	restoreNamed: (name: string) => `Restore ${name}`,
	restored: (name: string) => `"${name}" restored`,
	showAll: (count: string) => `Show all ${count}`
};

const fr: typeof en = {
	title: 'Supprimés récemment',
	details: (kind, count, shown, date) =>
		kind === 'base'
			? `Espace, ${plural('fr', count, { one: `${shown} table`, other: `${shown} tables` })}, supprimé le ${date}`
			: `Table, ${plural('fr', count, { one: `${shown} ligne`, other: `${shown} lignes` })}, supprimée le ${date}`,
	rows: (count, shown) => plural('fr', count, { one: `${shown} ligne`, other: `${shown} lignes` }),
	byGuest: (table, person, date) => `${table}, supprimé par ${person} le ${date}`,
	rowsRestored: (count) =>
		plural('fr', count, { one: 'Ligne restaurée', other: 'Lignes restaurées' }),
	thread: (until) => `Conversation, gardée jusqu’au ${until}`,
	restore: 'Restaurer',
	restoreNamed: (name) => `Restaurer ${name}`,
	restored: (name) => `« ${name} » restaurée`,
	showAll: (count) => `Tout afficher (${count})`
};

export default { en, fr };

export const deleted = area({ en, fr });
