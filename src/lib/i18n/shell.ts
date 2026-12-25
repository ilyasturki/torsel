import { plural } from './locale.ts';
import { area } from './runtime.ts';

function counted(changes: number, photos: number): string {
	return [
		...(changes === 0 ? [] : [changes === 1 ? '1 change' : `${changes} changes`]),
		...(photos === 0 ? [] : [photos === 1 ? '1 photo' : `${photos} photos`])
	].join(' and ');
}

function compté(changes: number, photos: number): string {
	return [
		...(changes === 0
			? []
			: [plural('fr', changes, { one: '# modification', other: '# modifications' })]),
		...(photos === 0 ? [] : [plural('fr', photos, { one: '# photo', other: '# photos' })])
	].join(' et ');
}

const en = {
	unreachable: 'Can’t reach this server.',
	notTorsel: 'This address isn’t a Torsel server.',
	serverProblem: 'This server is up but reports a problem.',
	sessionEnded: 'Your session has ended. Sign in again.',
	requestFailed: (status: number) => `Request failed (${status})`,
	noServer: 'No server connected.',
	nothingToUndo: 'Nothing to undo',
	nothingToRedo: 'Nothing to redo',
	undid: (label: string) => `Undid: ${label}`,
	redid: (label: string) => `Redid: ${label}`,
	undidSome: (label: string) => `Kept newer changes. Undid: ${label}`,
	redidSome: (label: string) => `Kept newer changes. Redid: ${label}`,
	leftAlone: 'Changed since, so left as is',
	tableCreated: (name: string) => `Table "${name}" created`,
	androidToken: 'Torsel on Android',
	tables: 'Tables',
	settings: 'Settings',
	allTables: 'All tables',
	ask: 'Ask',
	askOffline: 'Needs a connection',
	moved: (host: string) => `Torsel is now at ${host}`,
	movedContinue: 'Continue',
	movedShow: 'Show',
	movedUnsaved: (tables: string) => `Not saved yet: ${tables}`,
	movedUnsent: 'Changes not sent yet',
	movedSyncFailed: 'Sync failed',
	tablesOnlyHere: 'Your tables are only here. Sign in to take them along.',
	changesOnlyHere: (count: number) =>
		count === 1
			? '1 change is only here. Sign in to send it.'
			: `${count} changes are only here. Sign in to send them.`,
	signIn: 'Sign in',
	newRow: 'New row',
	rowCount: (count: number) => (count === 1 ? '1 row' : `${count} rows`),
	badAddress: 'That address doesn’t work.',
	serverAddress: 'Server address',
	connect: 'Connect',
	saveFailed: 'Couldn’t save on this device, <retry>retry</retry>',
	notSaved: 'Couldn’t save on this device',
	offline: (count: number) => `Offline, ${count} to send`,
	onlyHere: 'On this device only',
	synced: (when: string) => `Synced ${when}`,
	neverSynced: 'Not synced yet',
	signedOut: (count: number) =>
		count === 0
			? 'Session expired, your data stays here, <signin>sign in again</signin>'
			: count === 1
				? 'Session expired, 1 waiting edit stays here until you <signin>sign in again</signin>'
				: `Session expired, ${count} waiting edits stay here until you <signin>sign in again</signin>`,
	unsentHere: (count: number) =>
		count === 1
			? '1 edit stays on this device until you <signin>sign in again</signin>'
			: `${count} edits stay on this device until you <signin>sign in again</signin>`,
	syncFailed: 'Sync failed, <retry>retry</retry>',
	syncedRefused: 'Couldn’t change synced data',
	untitled: 'Untitled',
	notSynced: (name: string, table: string | null, others: number, large: boolean) =>
		`Couldn’t sync "${name}"${table === null ? '' : ` in "${table}"`}` +
		(others === 0 ? '' : ` and ${others} more`) +
		(large ? ': too large' : ''),
	otherAccount: 'This device holds another account’s data, <erase>erase it</erase>',
	otherUnsent: 'Some of it isn’t sent yet: sign out, then sign in with that account.',
	otherHere: 'These tables belong to another account than the one signed in here.',
	otherOffline: 'Nothing is lost. Go online, sign out, then sign in with that account.',
	eraseTitle: 'Erase this device?',
	eraseOtherTitle: 'Erase the other account’s data?',
	signOutTitle: 'Sign out?',
	lost: (changes: number, photos: number) => `${counted(changes, photos)} never sent will be lost.`,
	kept: (changes: number, photos: number) =>
		`${counted(changes, photos)} not sent yet ${changes + photos === 1 ? 'stays' : 'stay'} on this device.`,
	noPhotos: 'The export holds no photos.'
};

const fr: typeof en = {
	unreachable: 'Impossible de joindre ce serveur.',
	notTorsel: 'Cette adresse n’est pas un serveur Torsel.',
	serverProblem: 'Ce serveur répond mais signale un problème.',
	sessionEnded: 'Ta session a expiré. Reconnecte-toi.',
	requestFailed: (status) => `La requête a échoué (${status})`,
	noServer: 'Aucun serveur connecté.',
	nothingToUndo: 'Rien à annuler',
	nothingToRedo: 'Rien à rétablir',
	undid: (label) => `Annulé : ${label}`,
	redid: (label) => `Rétabli : ${label}`,
	undidSome: (label) => `Modifications récentes gardées. Annulé : ${label}`,
	redidSome: (label) => `Modifications récentes gardées. Rétabli : ${label}`,
	leftAlone: 'Modifié depuis, rien n’a été touché',
	tableCreated: (name) => `Table « ${name} » créée`,
	androidToken: 'Torsel sur Android',
	tables: 'Tables',
	settings: 'Réglages',
	allTables: 'Toutes les tables',
	ask: 'Demander',
	askOffline: 'Connexion requise',
	moved: (host: string) => `Torsel est maintenant sur ${host}`,
	movedContinue: 'Continuer',
	movedShow: 'Voir',
	movedUnsaved: (tables) => `Pas encore enregistré : ${tables}`,
	movedUnsent: 'Modifications pas encore envoyées',
	movedSyncFailed: 'Échec de la synchro',
	tablesOnlyHere: 'Tes tables sont seulement ici. Connecte-toi pour les emporter.',
	changesOnlyHere: (count) =>
		plural('fr', count, {
			one: '# modification est seulement ici. Connecte-toi pour l’envoyer.',
			other: '# modifications sont seulement ici. Connecte-toi pour les envoyer.'
		}),
	signIn: 'Se connecter',
	newRow: 'Nouvelle ligne',
	rowCount: (count) => plural('fr', count, { one: '# ligne', other: '# lignes' }),
	badAddress: 'Cette adresse ne marche pas.',
	serverAddress: 'Adresse du serveur',
	connect: 'Connecter',
	saveFailed: 'Échec de l’enregistrement sur cet appareil, <retry>réessayer</retry>',
	notSaved: 'Échec de l’enregistrement sur cet appareil',
	offline: (count) => `Hors ligne, ${count} à envoyer`,
	onlyHere: 'Sur cet appareil seulement',
	synced: (when) => `Synchronisé ${when}`,
	neverSynced: 'Pas encore synchronisé',
	signedOut: (count) =>
		count === 0
			? 'Session expirée, tes données restent ici, <signin>reconnecte-toi</signin>'
			: plural('fr', count, {
					one: 'Session expirée, # modification attend ici jusqu’à ce que tu te <signin>reconnectes</signin>',
					other:
						'Session expirée, # modifications attendent ici jusqu’à ce que tu te <signin>reconnectes</signin>'
				}),
	unsentHere: (count) =>
		plural('fr', count, {
			one: '# modification reste sur cet appareil jusqu’à ta <signin>reconnexion</signin>',
			other: '# modifications restent sur cet appareil jusqu’à ta <signin>reconnexion</signin>'
		}),
	syncFailed: 'Échec de la synchro, <retry>réessayer</retry>',
	syncedRefused: 'Données synchronisées non modifiables',
	untitled: 'Sans titre',
	notSynced: (name, table, others, large) =>
		`« ${name} »${table === null ? '' : ` dans « ${table} »`}` +
		(others === 0
			? ' non synchronisé'
			: plural('fr', others, {
					one: ' et # autre non synchronisés',
					other: ' et # autres non synchronisés'
				})) +
		(large ? ' : trop volumineux' : ''),
	otherAccount: 'Cet appareil contient les données d’un autre compte, <erase>les effacer</erase>',
	otherUnsent: 'Tout n’est pas envoyé : déconnecte-toi, puis connecte-toi avec ce compte.',
	otherHere: 'Ces tables sont à un autre compte que celui connecté ici.',
	otherOffline:
		'Rien n’est perdu. Repasse en ligne, déconnecte-toi, puis connecte-toi avec ce compte-là.',
	eraseTitle: 'Effacer cet appareil ?',
	eraseOtherTitle: 'Effacer les données de l’autre compte ?',
	signOutTitle: 'Se déconnecter ?',
	lost: (changes, photos) =>
		changes + photos === 1
			? `${compté(changes, photos)} jamais envoyée sera perdue.`
			: `${compté(changes, photos)} jamais envoyées seront perdues.`,
	kept: (changes, photos) =>
		changes + photos === 1
			? `${compté(changes, photos)} pas encore envoyée reste sur cet appareil.`
			: `${compté(changes, photos)} pas encore envoyées restent sur cet appareil.`,
	noPhotos: 'L’export ne contient pas les photos.'
};

export default { en, fr };

export const shell = area({ en, fr });
