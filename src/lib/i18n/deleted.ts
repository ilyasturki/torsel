import { plural } from './locale.ts';
import { area } from './runtime.ts';

const en = {
	title: 'Recently deleted',
	details: (kind: 'base' | 'table', count: number, shown: string, date: string) =>
		kind === 'base'
			? `Base, ${plural('en', count, { one: `${shown} table`, other: `${shown} tables` })}, deleted ${date}`
			: `Table, ${plural('en', count, { one: `${shown} row`, other: `${shown} rows` })}, deleted ${date}`,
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
			? `Base, ${plural('fr', count, { one: `${shown} table`, other: `${shown} tables` })}, supprimée le ${date}`
			: `Table, ${plural('fr', count, { one: `${shown} ligne`, other: `${shown} lignes` })}, supprimée le ${date}`,
	thread: (until) => `Conversation, gardée jusqu’au ${until}`,
	restore: 'Restaurer',
	restoreNamed: (name) => `Restaurer ${name}`,
	restored: (name) => `« ${name} » restaurée`,
	showAll: (count) => `Tout afficher (${count})`
};

export default { en, fr };

export const deleted = area({ en, fr });
