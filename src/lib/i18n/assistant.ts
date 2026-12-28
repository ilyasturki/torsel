import { plural } from './locale.ts';
import { defaultViewName } from './names.ts';
import { area } from './runtime.ts';

const en = {
	ask: 'Ask',
	history: 'History',
	newThread: 'New',
	threads: 'Threads',
	threadName: 'Thread name',
	renameThread: (title: string) => `Rename ${title}`,
	deleteThread: (title: string) => `Delete ${title}`,
	noThreads: 'No threads yet.',
	edit: 'Edit',
	undoAll: 'Undo all',
	redoAll: 'Redo all',
	working: 'Working…',
	reopen: 'Open the conversation',
	hideAnswer: 'Dismiss',
	// What the assistant is doing, by the tool it calls.
	steps: {
		list_bases: 'Reading your tables…',
		describe_base: 'Reading the schema…',
		query: 'Reading the data…',
		add_rows: 'Adding rows…',
		update_rows: 'Changing rows…',
		delete_rows: 'Deleting rows…',
		create_base: 'Creating a space…',
		create_table: 'Creating a table…',
		add_field: 'Adding a field…',
		update_field: 'Changing a field…',
		create_view: 'Adding to the table…',
		update_view: 'Changing the display…',
		rename: 'Renaming…',
		delete: 'Deleting…',
		import_file: 'Importing the file…',
		open: 'Opening…',
		export: 'Preparing the backup…',
		export_table: 'Exporting the table…',
		web_search: 'Searching the web…',
		read_page: 'Reading the page…',
		move: 'Moving…',
		lookup: 'Looking up the name…',
		undo: 'Undoing…',
		ask: 'Asking…',
		add_photo: 'Adding a photo…',
		get_photo: 'Looking at the photo…',
		duplicate: 'Duplicating…',
		read_source: 'Reading the link…',
		connect_source: 'Linking the table…',
		list_services: 'Reading the connections…',
		connect_service: 'Trying the service…',
		remove_service: 'Asking to remove…',
		refresh_source: 'Refreshing the table…',
		update_source: 'Changing the source…'
	} as Record<string, string>,
	editingLast: 'Editing your last message',
	attachedFiles: 'Attached files',
	removeFile: (name: string) => `Remove ${name}`,
	prompt: 'Ask about your tables',
	suggestions: 'Suggestions',
	mentionable: 'Tables and fields',
	sources: 'Sources',
	savePrompt: 'Save as a prompt',
	savedName: 'Prompt name',
	saved: 'Saved prompts',
	deleteSaved: (name: string) => `Delete ${name}`,
	promptSaved: 'Prompt saved',
	savedDeleted: 'Prompt deleted',
	fillWithAi: 'Fill with AI',
	fillPrompt: 'Prompt',
	fillHint: 'IMDb rating of {Title}',
	fillWeb: 'Search the web',
	fillNew: 'Fill new rows',
	fillEmpty: 'Fill empty cells',
	filling: (count: number) => (count === 1 ? 'Filling 1 cell…' : `Filling ${count} cells…`),
	filled: (count: number) => (count === 1 ? 'Filled 1 cell' : `Filled ${count} cells`),
	fillNothing: 'No empty cell to fill',
	fillFailed: 'Couldn’t fill the cells',
	attachFiles: 'Attach files',
	maxFiles: (count: number) => `${count} files at most`,
	stop: 'Stop',
	waitingUploads: 'Waiting for the files to upload',
	send: 'Send',
	uploadFailed: 'Upload failed.',
	kilobytes: (size: string) => `${size} KB`,
	megabytes: (size: string) => `${size} MB`,
	onSettings: 'Settings',
	onHome: 'All tables',
	onTable: (table: string, view: string | null, selected: number) => {
		const on = view === null ? `On ${table}` : `On ${table}, ${view}`;
		if (selected === 0) return on;
		return selected === 1 ? `${on}, 1 row selected` : `${on}, ${selected} rows selected`;
	},
	goOn: 'Approved, go on',
	needsServer: 'The assistant needs a connection to the server.',
	somethingWrong: 'Something went wrong. Try again.',
	stopped: 'Stopped.',
	threadDeleted: 'Thread deleted',
	fileTooBig: 'Files go up to 10 MB.',
	undoSummary: (summary: string) => `Undo: ${summary}`,
	limit: (scope: 'account' | 'instance', time: string, today: boolean) => {
		const reached =
			scope === 'account'
				? 'You’ve used today’s assistant budget.'
				: 'The assistant has used today’s budget on this server.';
		return `${reached} Ask again ${today ? 'at' : 'tomorrow at'} ${time}.`;
	},

	busy: 'The assistant is busy. Try again in a moment.',
	keyRefused: 'This server’s API key was refused.',
	unreachable: 'This server can’t reach the assistant.',
	stoppedResponding: 'The assistant stopped responding. Try again.',
	nothingToRetry: 'Nothing to try again.',
	declined: 'The assistant declined this request.',
	outOfRoom: 'The reply ran out of room. Ask again in smaller steps.',
	stoppedAfter: (steps: number) => `Stopped after ${steps} steps. Ask again to carry on.`,
	serverWrong: 'Something went wrong on the server. Try again.',

	noThread: 'no such thread',
	toolThread: 'This conversation belongs to a connected tool. Start a new one to ask.',
	promptTooLong: 'prompt is too long',
	savedEmpty: 'a saved prompt needs a name and a text',
	savedFull: (count: number) => `${count} saved prompts at most`,
	noSaved: 'no such saved prompt',
	fillRows: (count: number) => `a fill takes 1 to ${count} rows, each with its inputs`,
	noAssistant: 'this server has no assistant configured',
	alreadyAnswering: 'this thread is already answering',
	titleNeeded: 'a title is needed',
	filesTooBig: 'files go up to 10 MB',
	unreadable: 'this file type can’t be read',
	partOutOfOrder: 'this part doesn’t follow the last one',
	limitReached: 'today’s assistant budget is used up',

	addRows: (count: number, table: string) =>
		count === 1 ? `Add 1 row to ${table}` : `Add ${count} rows to ${table}`,
	changeRows: (count: number, table: string) =>
		count === 1 ? `Change 1 row in ${table}` : `Change ${count} rows in ${table}`,
	deleteRows: (count: number, table: string) =>
		count === 1 ? `Delete 1 row from ${table}` : `Delete ${count} rows from ${table}`,
	importRows: (count: number, table: string) =>
		count === 1 ? `Import 1 row into ${table}` : `Import ${count} rows into ${table}`,
	newBase: (name: string) => `New space "${name}"`,
	newTable: (name: string) => `New table "${name}"`,
	newConnection: (name: string) => `Connect "${name}"`,
	dropConnection: (name: string) => `Remove the connection "${name}"`,
	reach: (host: string) => `Call ${host}`,
	changeLink: (table: string) => `Change the link "${table}" reads`,
	stopSource: (table: string) => `Stop syncing "${table}"`,
	newTableFrom: (name: string, file: string) => `New table "${name}" from ${file}`,
	newField: (name: string, table: string) => `New field "${name}" in ${table}`,
	changeField: (name: string, table: string) => `Change field "${name}" in ${table}`,
	newView: (name: string, table: string) => `Add "${name}" to ${table}`,
	changeView: (name: string, table: string) => `Change "${name}" in ${table}`,
	deleteBase: (name: string) => `Delete space "${name}"`,
	deleteTable: (name: string) => `Delete table "${name}"`,
	deleteField: (name: string) => `Delete field "${name}"`,
	deleteView: (name: string) => `Delete "${name}"`,
	renameBase: (before: string, after: string) => `Rename space "${before}" to "${after}"`,
	renameTable: (before: string, after: string) => `Rename table "${before}" to "${after}"`,
	renameView: (before: string, after: string) => `Rename "${before}" to "${after}"`,
	restore: (name: string) => `Restore ${name}`,
	moveTable: (name: string, space: string) => `Move table "${name}" to space "${space}"`,
	moveTablePlace: (name: string) => `Move table "${name}"`,
	moveBase: (name: string) => `Move space "${name}"`,
	moveField: (name: string, table: string) => `Move field "${name}" in ${table}`,
	moveView: (name: string, table: string) => `Move "${name}" in ${table}`
};

const q = (text: string): string => `« ${text} »`;

const fr: typeof en = {
	ask: 'Demander',
	history: 'Historique',
	newThread: 'Nouvelle',
	threads: 'Conversations',
	threadName: 'Nom de la conversation',
	renameThread: (title) => `Renommer ${title}`,
	deleteThread: (title) => `Supprimer ${title}`,
	noThreads: 'Aucune conversation.',
	edit: 'Modifier',
	undoAll: 'Tout annuler',
	redoAll: 'Tout rétablir',
	working: 'En cours…',
	reopen: 'Rouvrir la conversation',
	hideAnswer: 'Masquer',
	steps: {
		list_bases: 'Lecture de tes tables…',
		describe_base: 'Lecture du schéma…',
		query: 'Lecture des données…',
		add_rows: 'Ajout des lignes…',
		update_rows: 'Modification des lignes…',
		delete_rows: 'Suppression des lignes…',
		create_base: 'Création de l’espace…',
		create_table: 'Création de la table…',
		add_field: 'Ajout du champ…',
		update_field: 'Modification du champ…',
		create_view: 'Ajout à la table…',
		update_view: 'Modification de l’affichage…',
		rename: 'Renommage…',
		delete: 'Suppression…',
		import_file: 'Import du fichier…',
		open: 'Ouverture…',
		export: 'Préparation de la sauvegarde…',
		export_table: 'Export de la table…',
		web_search: 'Recherche sur le web…',
		read_page: 'Lecture de la page…',
		move: 'Déplacement…',
		lookup: 'Recherche du nom…',
		undo: 'Annulation…',
		ask: 'Une question…',
		add_photo: 'Ajout d’une photo…',
		get_photo: 'Lecture de la photo…',
		duplicate: 'Duplication…',
		read_source: 'Lecture du lien…',
		connect_source: 'Liaison de la table…',
		list_services: 'Lecture des connexions…',
		connect_service: 'Essai du service…',
		remove_service: 'Demande de retrait…',
		refresh_source: 'Actualisation de la table…',
		update_source: 'Modification de la source…'
	},
	editingLast: 'Tu modifies ton dernier message',
	attachedFiles: 'Fichiers joints',
	removeFile: (name) => `Retirer ${name}`,
	prompt: 'Pose une question sur tes tables',
	suggestions: 'Suggestions',
	mentionable: 'Tables et champs',
	sources: 'Sources',
	savePrompt: 'Enregistrer la demande',
	savedName: 'Nom de la demande',
	saved: 'Demandes enregistrées',
	deleteSaved: (name) => `Supprimer ${name}`,
	promptSaved: 'Demande enregistrée',
	savedDeleted: 'Demande supprimée',
	fillWithAi: 'Remplir avec l’IA',
	fillPrompt: 'Consigne',
	fillHint: 'Note IMDb de {Title}',
	fillWeb: 'Chercher sur le web',
	fillNew: 'Remplir les nouvelles lignes',
	fillEmpty: 'Remplir les cellules vides',
	filling: (count) =>
		count === 1 ? 'Remplissage d’1 cellule…' : `Remplissage de ${count} cellules…`,
	filled: (count) => (count === 1 ? '1 cellule remplie' : `${count} cellules remplies`),
	fillNothing: 'Aucune cellule vide à remplir',
	fillFailed: 'Impossible de remplir les cellules',
	attachFiles: 'Joindre des fichiers',
	maxFiles: (count) => `${count} fichiers au maximum`,
	stop: 'Arrêter',
	waitingUploads: 'Envoi des fichiers en cours',
	send: 'Envoyer',
	uploadFailed: 'Échec de l’envoi.',
	kilobytes: (size) => `${size} Ko`,
	megabytes: (size) => `${size} Mo`,
	onSettings: 'Réglages',
	onHome: 'Toutes les tables',
	onTable: (table, view, selected) => {
		const on = view === null ? `Sur ${table}` : `Sur ${table}, ${view}`;
		if (selected === 0) return on;
		return plural('fr', selected, {
			one: `${on}, # ligne sélectionnée`,
			other: `${on}, # lignes sélectionnées`
		});
	},
	goOn: 'C’est approuvé, continue',
	needsServer: 'L’assistant a besoin d’une connexion au serveur.',
	somethingWrong: 'Un problème est survenu. Réessaie.',
	stopped: 'Arrêté.',
	threadDeleted: 'Conversation supprimée',
	fileTooBig: 'Fichiers limités à 10 Mo.',
	undoSummary: (summary) => `Annulation : ${summary}`,
	limit: (scope, time, today) => {
		const reached =
			scope === 'account'
				? 'Tu as utilisé le budget du jour de l’assistant.'
				: 'L’assistant a utilisé le budget du jour sur ce serveur.';
		return `${reached} Redemande ${today ? 'à' : 'demain à'} ${time}.`;
	},

	busy: 'L’assistant est occupé. Réessaie dans un instant.',
	keyRefused: 'La clé d’API de ce serveur a été refusée.',
	unreachable: 'Ce serveur n’arrive pas à joindre l’assistant.',
	stoppedResponding: 'L’assistant ne répond plus. Réessaie.',
	nothingToRetry: 'Rien à réessayer.',
	declined: 'L’assistant a refusé cette demande.',
	outOfRoom: 'La réponse a manqué de place. Redemande en plusieurs étapes.',
	stoppedAfter: (steps) =>
		plural('fr', steps, {
			one: 'Arrêté après # étape. Redemande pour continuer.',
			other: 'Arrêté après # étapes. Redemande pour continuer.'
		}),
	serverWrong: 'Un problème est survenu sur le serveur. Réessaie.',

	noThread: 'conversation introuvable',
	toolThread:
		'Cette conversation appartient à un outil connecté. Ouvre-en une nouvelle pour poser ta question.',
	promptTooLong: 'message trop long',
	savedEmpty: 'une demande enregistrée a besoin d’un nom et d’un texte',
	savedFull: (count) => `${count} demandes enregistrées au maximum`,
	noSaved: 'demande enregistrée introuvable',
	fillRows: (count) => `un remplissage prend de 1 à ${count} lignes, chacune avec ses entrées`,
	noAssistant: 'ce serveur n’a pas d’assistant configuré',
	alreadyAnswering: 'cette conversation répond déjà',
	titleNeeded: 'il faut un titre',
	filesTooBig: 'fichiers limités à 10 Mo',
	unreadable: 'ce type de fichier ne peut pas être lu',
	partOutOfOrder: 'cette partie ne suit pas la précédente',
	limitReached: 'le budget du jour de l’assistant est épuisé',

	addRows: (count, table) =>
		plural('fr', count, {
			one: `# ligne ajoutée à ${table}`,
			other: `# lignes ajoutées à ${table}`
		}),
	changeRows: (count, table) =>
		plural('fr', count, {
			one: `# ligne modifiée dans ${table}`,
			other: `# lignes modifiées dans ${table}`
		}),
	deleteRows: (count, table) =>
		plural('fr', count, {
			one: `# ligne supprimée de ${table}`,
			other: `# lignes supprimées de ${table}`
		}),
	importRows: (count, table) =>
		plural('fr', count, {
			one: `# ligne importée dans ${table}`,
			other: `# lignes importées dans ${table}`
		}),
	newBase: (name) => `Nouvel espace ${q(name)}`,
	newTable: (name) => `Nouvelle table ${q(name)}`,
	newConnection: (name) => `Connexion à ${q(name)}`,
	dropConnection: (name) => `Retirer la connexion ${q(name)}`,
	reach: (host) => `Appeler ${host}`,
	changeLink: (table) => `Changer le lien de ${q(table)}`,
	stopSource: (table) => `Arrêter la synchro de ${q(table)}`,
	newTableFrom: (name, file) => `Nouvelle table ${q(name)} depuis ${file}`,
	newField: (name, table) => `Nouveau champ ${q(name)} dans ${table}`,
	changeField: (name, table) => `Champ ${q(name)} modifié dans ${table}`,
	newView: (name, table) => `${q(name)} ajouté à ${table}`,
	changeView: (name, table) => `${q(name)} modifié dans ${table}`,
	deleteBase: (name) => `Espace ${q(name)} supprimé`,
	deleteTable: (name) => `Table ${q(name)} supprimée`,
	deleteField: (name) => `Champ ${q(name)} supprimé`,
	deleteView: (name) => `${q(name)} supprimé`,
	renameBase: (before, after) => `Espace ${q(before)} renommé en ${q(after)}`,
	renameTable: (before, after) => `Table ${q(before)} renommée en ${q(after)}`,
	renameView: (before, after) => `${q(before)} renommé en ${q(after)}`,
	restore: (name) => `Restauration de ${name}`,
	moveTable: (name, space) => `Table ${q(name)} déplacée dans l’espace ${q(space)}`,
	moveTablePlace: (name) => `Table ${q(name)} déplacée`,
	moveBase: (name) => `Espace ${q(name)} déplacé`,
	moveField: (name, table) => `Champ ${q(name)} déplacé dans ${table}`,
	moveView: (name, table) => `${q(name)} déplacé dans ${table}`
};

/** How summaries already stored were worded. */
export const formerSummaries = {
	en: {
		newView: (name: string, table: string) => `New view "${name}" on ${table}`,
		changeView: (name: string, table: string) => `Change view "${name}" on ${table}`,
		deleteView: (name: string) => `Delete view "${name}"`,
		renameView: (before: string, after: string) => `Rename view "${before}" to "${after}"`,
		moveView: (name: string, table: string) => `Move view "${name}" on ${table}`,
		newBase: (name: string) => `New base "${name}"`,
		deleteBase: (name: string) => `Delete base "${name}"`,
		renameBase: (before: string, after: string) => `Rename base "${before}" to "${after}"`
	},
	fr: {
		newView: (name: string, table: string) => `Nouvelle vue ${q(name)} sur ${table}`,
		changeView: (name: string, table: string) => `Vue ${q(name)} modifiée sur ${table}`,
		deleteView: (name: string) => `Vue ${q(name)} supprimée`,
		renameView: (before: string, after: string) => `Vue ${q(before)} renommée en ${q(after)}`,
		moveView: (name: string, table: string) => `Vue ${q(name)} déplacée sur ${table}`,
		newBase: (name: string) => `Nouvelle base ${q(name)}`,
		deleteBase: (name: string) => `Base ${q(name)} supprimée`,
		renameBase: (before: string, after: string) => `Base ${q(before)} renommée en ${q(after)}`
	}
};

export default { en, fr };

/** The assistant's panel, its events and the change summaries the server writes. */
export const assistantCatalogs = { en, fr };
export const assistant = area(assistantCatalogs);

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** A context line was stored as it read when sent: said again in the current language. */
export function whereNow(where: string): string {
	for (const set of Object.values(assistantCatalogs)) {
		if (where === set.onSettings) return assistant.onSettings;
		if (where === set.onHome) return assistant.onHome;
		// Selected first: the plain shape matches those lines too.
		for (const selected of [2, 1, 0]) {
			const shape = escaped(set.onTable('\0', null, selected))
				.replace('\0', '(?<place>.+?)')
				.replace(String(selected || '\0'), '(?<count>\\d+)');
			const found = new RegExp(`^${shape}$`, 'u').exec(where)?.groups;
			if (found === undefined) continue;
			const comma = found.place.lastIndexOf(', ');
			const place =
				comma === -1
					? found.place
					: `${found.place.slice(0, comma)}, ${defaultViewName(found.place.slice(comma + 2))}`;
			return assistant.onTable(place, null, Number(found.count ?? 0));
		}
	}
	return where;
}
