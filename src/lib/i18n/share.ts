import { plural } from './locale.ts';
import { area } from './runtime.ts';

const en = {
	share: 'Share',
	title: (table: string) => `Share “${table}”`,
	email: 'Email address',
	access: 'Access',
	invite: 'Invite',
	roles: { viewer: 'Can view', editor: 'Can edit rows' },
	roleOf: (person: string) => `What ${person} can do`,
	people: 'Shared with',
	remove: (person: string) => `Remove ${person}`,
	invited: (person: string) => `Invitation sent to ${person}`,
	notMailed: (person: string) =>
		`The email couldn’t be sent. ${person} will find the invitation in Torsel.`,
	states: { pending: 'waiting', refused: 'declined' },
	roleChanged: (person: string, role: string) => `${person}: ${role.toLowerCase()}`,
	removed: (person: string) => `No longer shared with ${person}`,
	crosses: (field: string) =>
		`“${field}” reads rows of another table, which would have to be shared too. A table like this can’t be shared yet.`,
	failed: 'Couldn’t reach the server.',
	sharedBy: (owner: string) => `Shared by ${owner}`,
	gone: (table: string, unsent: number) =>
		`“${table}” is no longer shared with you.${unsent === 0 ? '' : ` ${plural('en', unsent, { one: '1 change', other: `${unsent} changes` })} made here couldn’t be sent.`}`,
	unshared: 'This table is no longer shared with you.',
	leave: 'Leave table',
	leaveTitle: (table: string) => `Leave “${table}”?`,
	leaveMeans: (owner: string) =>
		`It will be removed from your devices. To get it back, ${owner} has to share it with you again.`,
	stay: 'Stay',
	notSynced: 'Not synced yet. Try again once you are online.',
	refused: {
		self: 'This is your own address.',
		crossing: 'A table with link fields can’t be shared yet.',
		many: 'A table can be shared with 50 people at most.',
		waiting: 'This person hasn’t answered your other invitations yet.',
		sent: 'Too many of your invitations are still waiting for an answer.'
	},
	invitations: 'Invitations',
	untitled: 'Untitled',
	invites: (owner: string, table: string) => `${owner} wants to share “${table}” with you`,
	accept: 'Accept',
	refuse: 'Decline',
	refusedOne: 'Invitation declined',
	moreInvitations: (count: number) =>
		plural('en', count, { one: '1 more invitation', other: `${count} more invitations` }),
	noInvitation: 'This invitation is gone, or was sent to another address.',
	ownTwin: 'You already have this table: yours and this one can’t be open together.',
	rival: (table: string, owner: string) =>
		`This table can’t be open together with “${table}”, shared by ${owner}. Leave that one first.`,
	full: 'You already hold as many shared tables as you can. Leave one first.'
};

const fr: typeof en = {
	share: 'Partager',
	title: (table) => `Partager «\u00a0${table}\u00a0»`,
	email: 'Adresse email',
	access: 'Accès',
	invite: 'Inviter',
	roles: { viewer: 'Peut voir', editor: 'Peut modifier les lignes' },
	roleOf: (person) => `Ce que ${person} peut faire`,
	people: 'Partagée avec',
	remove: (person) => `Retirer ${person}`,
	invited: (person) => `Invitation envoyée à ${person}`,
	notMailed: (person) => `L’email n’est pas parti. ${person} trouvera l’invitation dans Torsel.`,
	states: { pending: 'en attente', refused: 'refusée' },
	roleChanged: (person, role) => `${person}\u00a0: ${role.toLowerCase()}`,
	removed: (person) => `La table n’est plus partagée avec ${person}`,
	crosses: (field) =>
		`«\u00a0${field}\u00a0» lit les lignes d’une autre table, qu’il faudrait partager aussi. Une table comme celle-ci ne peut pas encore être partagée.`,
	failed: 'Serveur injoignable.',
	sharedBy: (owner) => `Partagé par ${owner}`,
	gone: (table, unsent) =>
		`«\u00a0${table}\u00a0» n’est plus partagée avec toi.${unsent === 0 ? '' : ` ${plural('fr', unsent, { one: '1 modification faite ici n’a pas pu être envoyée', other: `${unsent} modifications faites ici n’ont pas pu être envoyées` })}.`}`,
	unshared: 'Cette table n’est plus partagée avec toi.',
	leave: 'Quitter la table',
	leaveTitle: (table) => `Quitter «\u00a0${table}\u00a0»\u00a0?`,
	leaveMeans: (owner) =>
		`Elle disparaîtra de tes appareils. Pour la retrouver, il faudra que ${owner} la partage de nouveau avec toi.`,
	stay: 'Rester',
	notSynced: 'Pas encore synchronisée. Réessaie une fois en ligne.',
	refused: {
		self: 'C’est ta propre adresse.',
		crossing: 'Une table avec des champs lien ne peut pas encore être partagée.',
		many: 'Une table se partage avec 50 personnes au plus.',
		waiting: 'Cette personne n’a pas encore répondu à tes autres invitations.',
		sent: 'Trop de tes invitations attendent encore une réponse.'
	},
	invitations: 'Invitations',
	untitled: 'Sans titre',
	invites: (owner, table) => `${owner} veut partager «\u00a0${table}\u00a0» avec toi`,
	accept: 'Accepter',
	refuse: 'Refuser',
	refusedOne: 'Invitation refusée',
	moreInvitations: (count) =>
		plural('fr', count, { one: '1 autre invitation', other: `${count} autres invitations` }),
	noInvitation: 'Cette invitation n’existe plus, ou elle a été envoyée à une autre adresse.',
	ownTwin:
		'Tu as déjà cette table\u00a0: la tienne et celle-ci ne peuvent pas être ouvertes ensemble.',
	rival: (table, owner) =>
		`Cette table ne peut pas être ouverte avec «\u00a0${table}\u00a0», partagée par ${owner}. Quitte d’abord celle-là.`,
	full: 'Tu as déjà autant de tables partagées que possible. Quittes-en une d’abord.'
};

export default { en, fr };

export const share = area({ en, fr });
