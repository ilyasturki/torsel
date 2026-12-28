import { area } from './runtime.ts';

const en = {
	signedOut: 'Signed out. Your data stays on this device.',
	stillSignedIn: 'Couldn’t reach the server, so you’re still signed in.',
	tokenFailed: 'Couldn’t create the token. Try again.',
	revokeFailed: 'Couldn’t revoke the token. Try again.',
	server: 'Server',
	change: 'Change',
	accountTitle: 'Account settings',
	deviceTitle: 'This device’s settings',
	account: 'Account',
	noAccount: 'none, your tables are here',
	signOut: 'Sign out',
	signIn: 'Sign in',
	serverUnreachable: 'Can’t reach the server right now.',
	apps: 'Torsel in your apps',
	otherApps: 'Other',
	tokens: 'Access tokens',
	scriptTokens: 'Access tokens, for a script',
	manage: 'Manage',
	anyApp: 'Any other app',
	copy: 'Copy',
	copyLink: 'Copy link',
	copied: 'Copied',
	openIn: (app: string) => `Open ${app}`,
	connected: (app: string) => `${app} is connected`,
	disconnect: 'Disconnect',
	onPhone: 'Do this once on a computer. Claude then has it on your phone.',
	claudeSteps: [
		'Open Claude: everything is already filled in.',
		'Press <b>Add</b>, then <b>Connect</b>.',
		'Accept on Torsel’s page.'
	],
	claudeFree: 'A free Claude account takes only one added tool at a time.',
	chatgptLimit: 'From the ChatGPT website only, not from its app.',
	chatgptSteps: [
		'Open ChatGPT on a computer: <b>+</b>, then <b>Add custom MCP server</b>.',
		'Paste the address, choose <b>OAuth</b>, then <b>Create as a plugin</b>.',
		'Sign in, then write <b>@Torsel</b> in a message.'
	],
	geminiLimit: 'Google keeps this to personal accounts in the United States, in English.',
	geminiSteps: [
		'Open Gemini on a computer: <b>Settings</b>, then <b>Connected Apps</b>.',
		'Paste the address, then <b>Connect</b>.',
		'Sign in, then write <b>@Torsel</b>.'
	],
	apiAddress: 'API address',
	apiDocs: 'API docs',
	tokenName: 'Token name',
	createToken: 'Create token',
	copyNow: 'Copy it now. It won’t be shown again.',
	access: 'Access',
	expiry: 'Expiry',
	readWrite: 'Read and write',
	readOnly: 'Read only',
	noExpiry: 'No expiry',
	days: (count: number) => `${count} days`,
	oneYear: '1 year',
	tokenDetails: (
		prefix: string,
		access: 'read' | 'write',
		lastUsed: string | null,
		expires: { date: string; past: boolean } | null
	) =>
		[
			`${prefix}…`,
			access === 'read' ? 'read only' : 'read and write',
			lastUsed === null ? 'never used' : `last used ${lastUsed}`,
			...(expires === null ? [] : [`${expires.past ? 'expired' : 'expires'} ${expires.date}`])
		].join(', '),
	revoke: 'Revoke',
	appDetails: (host: string | null, access: 'read' | 'write', lastUsed: string | null) =>
		[
			...(host === null ? [] : [host]),
			access === 'read' ? 'read only' : 'read and write',
			lastUsed === null ? 'never used' : `last used ${lastUsed}`
		].join(', '),
	appRevokeFailed: 'Couldn’t disconnect the app. Try again.',
	services: 'Services',
	links: 'When the assistant opens a link',
	askInDoubt: 'Ask when in doubt',
	alwaysAsk: 'Always ask',
	linksFailed: 'Couldn’t save this choice. Try again.',
	export: 'Export',
	data: 'Your data',
	download: 'Download a copy',
	thisDevice: 'This device',
	cantUndo: 'This can’t be undone.',
	eraseForGood: 'Erase for good',
	webToken: 'Web'
};

const fr: typeof en = {
	signedOut: 'Déconnecté. Tes données restent sur cet appareil.',
	stillSignedIn: 'Serveur injoignable, ta session reste ouverte.',
	tokenFailed: 'Impossible de créer le jeton. Réessaie.',
	revokeFailed: 'Impossible de révoquer le jeton. Réessaie.',
	server: 'Serveur',
	change: 'Changer',
	accountTitle: 'Réglages du compte',
	deviceTitle: 'Réglages de cet appareil',
	account: 'Compte',
	noAccount: 'aucun, tes tables sont ici',
	signOut: 'Se déconnecter',
	signIn: 'Se connecter',
	serverUnreachable: 'Serveur injoignable pour le moment.',
	apps: 'Torsel dans tes applis',
	otherApps: 'Autre',
	tokens: 'Jetons d’accès',
	scriptTokens: 'Jetons d’accès, pour un script',
	manage: 'Gérer',
	anyApp: 'Toute autre appli',
	copy: 'Copier',
	copyLink: 'Copier le lien',
	copied: 'Copié',
	openIn: (app) => `Ouvrir ${app}`,
	connected: (app) => `${app} est connecté`,
	disconnect: 'Déconnecter',
	onPhone: 'À faire une fois sur un ordinateur. Claude le retrouve ensuite sur ton téléphone.',
	claudeSteps: [
		'Ouvre Claude : tout est déjà rempli.',
		'Clique sur <b>Add</b>, puis <b>Connect</b>.',
		'Accepte sur la page de Torsel.'
	],
	claudeFree: 'Sur un compte Claude gratuit, un seul outil ajouté à la fois.',
	chatgptLimit: 'Depuis le site de ChatGPT seulement, pas depuis son appli.',
	chatgptSteps: [
		'Ouvre ChatGPT sur un ordinateur : <b>+</b>, puis <b>Add custom MCP server</b>.',
		'Colle l’adresse, choisis <b>OAuth</b>, puis <b>Create as a plugin</b>.',
		'Connecte-toi, puis écris <b>@Torsel</b> dans un message.'
	],
	geminiLimit: 'Google le réserve aux comptes personnels aux États-Unis, en anglais.',
	geminiSteps: [
		'Ouvre Gemini sur un ordinateur : <b>Settings</b>, puis <b>Connected Apps</b>.',
		'Colle l’adresse, puis <b>Connect</b>.',
		'Connecte-toi, puis écris <b>@Torsel</b>.'
	],
	apiAddress: 'Adresse de l’API',
	apiDocs: 'Doc de l’API',
	tokenName: 'Nom du jeton',
	createToken: 'Créer un jeton',
	copyNow: 'Copie-le maintenant. Il ne sera plus affiché.',
	access: 'Accès',
	expiry: 'Expiration',
	readWrite: 'Lecture et écriture',
	readOnly: 'Lecture seule',
	noExpiry: 'Sans expiration',
	days: (count) => `${count} jours`,
	oneYear: '1 an',
	tokenDetails: (prefix, access, lastUsed, expires) =>
		[
			`${prefix}…`,
			access === 'read' ? 'lecture seule' : 'lecture et écriture',
			lastUsed === null ? 'jamais utilisé' : `utilisé le ${lastUsed}`,
			...(expires === null ? [] : [`${expires.past ? 'a expiré le' : 'expire le'} ${expires.date}`])
		].join(', '),
	revoke: 'Révoquer',
	appDetails: (host, access, lastUsed) =>
		[
			...(host === null ? [] : [host]),
			access === 'read' ? 'lecture seule' : 'lecture et écriture',
			lastUsed === null ? 'jamais utilisée' : `utilisée le ${lastUsed}`
		].join(', '),
	appRevokeFailed: 'Impossible de déconnecter l’appli. Réessaie.',
	services: 'Services',
	links: 'Quand l’assistant ouvre un lien',
	askInDoubt: 'Demander en cas de doute',
	alwaysAsk: 'Toujours demander',
	linksFailed: 'Impossible d’enregistrer ce choix. Réessaie.',
	export: 'Exporter',
	data: 'Tes données',
	download: 'Télécharger une copie',
	thisDevice: 'Cet appareil',
	cantUndo: 'Impossible de revenir en arrière.',
	eraseForGood: 'Tout effacer',
	webToken: 'Navigateur'
};

export default { en, fr };

export const settings = area({ en, fr });
