import { area } from './runtime.ts';

const en = {
	tableDeleted: (name: string) => `Table "${name}" deleted`,
	tableDuplicated: (name: string) => `Table "${name}" added`,
	duplicateTable: 'Duplicate table',
	renameTable: 'Rename table',
	fitAll: 'Fit all columns',
	importHere: 'Import into this table',
	exportCsv: 'Export as CSV',
	deleteTable: 'Delete table',
	deleteAsk: (name: string) => `Delete "${name}"?`,
	deleteMeans: (rows: number) =>
		rows === 0 ? 'It has no rows.' : rows === 1 ? 'Its row goes too.' : `Its ${rows} rows go too.`,
	newTable: 'New table',
	jump: 'Jump to a table',
	tableRenamed: 'Table renamed',
	tableName: 'Table name',
	nameTaken: (name: string) => `A table named "${name}" already exists.`,
	rowChanged: 'Row changed',
	rowAdded: 'Row added',
	rowDeleted: 'Row deleted',
	row: 'Row',
	position: (at: number, total: number) => `${at} of ${total}`,
	previousRow: 'Previous row',
	nextRow: 'Next row',
	deleteRow: 'Delete row',
	notFound: 'Table not found',
	gone: 'This table no longer exists.',
	seeTables: 'See your tables',
	cantCalculate: (field: string, problem: string) => `${field} can't be calculated: ${problem}`,
	empty: 'This table is empty.',
	addField: 'Add a field',
	importFile: 'Import a file',
	noView: 'Nothing shows this table yet. Add rows or a chart from “…”, above.'
};

const fr: typeof en = {
	tableDeleted: (name) => `Table « ${name} » supprimée`,
	tableDuplicated: (name) => `Table « ${name} » ajoutée`,
	duplicateTable: 'Dupliquer la table',
	renameTable: 'Renommer la table',
	fitAll: 'Ajuster toutes les colonnes',
	importHere: 'Importer dans cette table',
	exportCsv: 'Exporter en CSV',
	deleteTable: 'Supprimer la table',
	deleteAsk: (name) => `Supprimer «\u00a0${name}\u00a0»\u00a0?`,
	deleteMeans: (rows) =>
		rows === 0
			? 'Elle n’a aucune ligne.'
			: rows === 1
				? 'Sa ligne part avec.'
				: `Ses ${rows} lignes partent avec.`,
	newTable: 'Nouvelle table',
	jump: 'Aller à une table',
	tableRenamed: 'Table renommée',
	tableName: 'Nom de la table',
	nameTaken: (name) => `Une table « ${name} » existe déjà.`,
	rowChanged: 'Ligne modifiée',
	rowAdded: 'Ligne ajoutée',
	rowDeleted: 'Ligne supprimée',
	row: 'Ligne',
	position: (at, total) => `${at} sur ${total}`,
	previousRow: 'Ligne précédente',
	nextRow: 'Ligne suivante',
	deleteRow: 'Supprimer la ligne',
	notFound: 'Table introuvable',
	gone: 'Cette table n’existe plus.',
	seeTables: 'Voir tes tables',
	cantCalculate: (field, problem) => `Impossible de calculer ${field} : ${problem}`,
	empty: 'Cette table est vide.',
	addField: 'Ajouter un champ',
	importFile: 'Importer un fichier',
	noView:
		'Rien n’affiche encore cette table. Ajoute des lignes ou un graphique depuis «\u00a0…\u00a0», en haut.'
};

export default { en, fr };

export const table = area({ en, fr });
