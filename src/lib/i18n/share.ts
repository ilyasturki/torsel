import { plural } from './locale.ts';
import { area } from './runtime.ts';

const unsentEn = (count: number): string =>
	count === 0
		? ''
		: ` ${plural('en', count, { one: '1 change', other: '# changes' })} made here couldn’t be sent.`;

const unsentFr = (count: number): string =>
	count === 0
		? ''
		: ` ${plural('fr', count, { one: '1 modification faite ici n’a pas pu être envoyée', other: '# modifications faites ici n’ont pas pu être envoyées' })}.`;

const en = {
	share: 'Share',
	title: (table: string) => `Share “${table}”`,
	email: 'Email address',
	access: 'Access',
	invite: 'Invite',
	roles: { viewer: 'Can view', editor: 'Can edit rows' },
	roleOf: (person: string) => `What ${person} can do`,
	people: 'Shared with',
	sharedOut: 'shared with others',
	remove: (person: string) => `Remove ${person}`,
	invited: (person: string) => `Invitation sent to ${person}`,
	notMailed: (person: string) =>
		`The email couldn’t be sent. ${person} will find the invitation in Torsel.`,
	resend: 'Send again',
	resendTo: (person: string) => `Send the invitation to ${person} again`,
	notMailedAgain: (person: string) =>
		`The email couldn’t be sent again. ${person} can find the invitation in Torsel.`,
	mailsSpent: (person: string) =>
		`No more emails to ${person} today. You can send the invitation again tomorrow.`,
	notListed: 'This person is no longer on the list.',
	states: { pending: 'waiting', refused: 'declined' },
	roleChanged: (person: string, role: string) => `${person}: ${role.toLowerCase()}`,
	removed: (person: string) => `No longer shared with ${person}`,
	crosses: (field: string) =>
		`“${field}” reads rows of another table, which would have to be shared too. A table like this can’t be shared yet.`,
	failed: 'Couldn’t reach the server.',
	sharedBy: (owner: string) => `Shared by ${owner}`,
	gone: (table: string, unsent: number) =>
		`“${table}” is no longer shared with you.${unsentEn(unsent)}`,
	left: (table: string, unsent: number) => `You left “${table}”.${unsentEn(unsent)}`,
	readOnly: (table: string, unsent: number) =>
		`You can now only view “${table}”.${unsentEn(unsent)}`,
	rowUnadded: (row: string) => `The new row “${row}” couldn’t be added.`,
	rowsUnadded: (count: number) => `${count} new rows couldn’t be added.`,
	rowDeleted: (row: string) =>
		`The row “${row}” was deleted in the meantime. Your change to it wasn’t kept.`,
	rowsDeleted: (count: number) =>
		`${count} rows you changed were deleted in the meantime. Your changes weren’t kept.`,
	unshared: 'This table is no longer shared with you.',
	leave: 'Leave table',
	leaveTitle: (table: string) => `Leave “${table}”?`,
	leaveMeans: (owner: string) =>
		`It will be removed from your devices. To get it back, ${owner} has to share it with you again.`,
	stay: 'Stay',
	notSynced: 'Not synced yet. Try again once you are online.',
	refused: {
		self: 'This is your own address.',
		already: 'This person is already on the list.',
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
	withdrawn: 'This invitation no longer exists.',
	noInvitation: 'This invitation is gone, or was sent to another address.',
	notYours: (account: string) =>
		`There’s no invitation for ${account} here. If its email reached you at another address, sign in with that one. If not, ask to be invited again.`,
	otherAddress: 'Use another address',
	signInFor: 'To see the invitation, use the address that got its email.',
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
	sharedOut: 'partagée avec d’autres',
	remove: (person) => `Retirer ${person}`,
	invited: (person) => `Invitation envoyée à ${person}`,
	notMailed: (person) => `L’email n’est pas parti. ${person} trouvera l’invitation dans Torsel.`,
	resend: 'Renvoyer',
	resendTo: (person) => `Renvoyer l’invitation à ${person}`,
	notMailedAgain: (person) =>
		`L’email n’est pas reparti. ${person} peut trouver l’invitation dans Torsel.`,
	mailsSpent: (person) =>
		`Plus d’email pour ${person} aujourd’hui. Tu pourras renvoyer l’invitation demain.`,
	notListed: 'Cette personne n’est plus dans la liste.',
	states: { pending: 'en attente', refused: 'refusée' },
	roleChanged: (person, role) => `${person}\u00a0: ${role.toLowerCase()}`,
	removed: (person) => `La table n’est plus partagée avec ${person}`,
	crosses: (field) =>
		`«\u00a0${field}\u00a0» lit les lignes d’une autre table, qu’il faudrait partager aussi. Une table comme celle-ci ne peut pas encore être partagée.`,
	failed: 'Serveur injoignable.',
	sharedBy: (owner) => `Partagé par ${owner}`,
	gone: (table, unsent) =>
		`«\u00a0${table}\u00a0» n’est plus partagée avec toi.${unsentFr(unsent)}`,
	left: (table, unsent) => `Tu as quitté «\u00a0${table}\u00a0».${unsentFr(unsent)}`,
	readOnly: (table, unsent) =>
		`«\u00a0${table}\u00a0» est passée en lecture seule.${unsentFr(unsent)}`,
	rowUnadded: (row) => `La nouvelle ligne «\u00a0${row}\u00a0» n’a pas pu être ajoutée.`,
	rowsUnadded: (count) => `${count} nouvelles lignes n’ont pas pu être ajoutées.`,
	rowDeleted: (row) =>
		`La ligne «\u00a0${row}\u00a0» a été supprimée entre-temps. Ta modification n’a pas été gardée.`,
	rowsDeleted: (count) =>
		`${count} lignes que tu avais modifiées ont été supprimées entre-temps. Tes modifications n’ont pas été gardées.`,
	unshared: 'Cette table n’est plus partagée avec toi.',
	leave: 'Quitter la table',
	leaveTitle: (table) => `Quitter «\u00a0${table}\u00a0»\u00a0?`,
	leaveMeans: (owner) =>
		`Elle disparaîtra de tes appareils. Pour la retrouver, il faudra que ${owner} la partage de nouveau avec toi.`,
	stay: 'Rester',
	notSynced: 'Pas encore synchronisée. Réessaie une fois en ligne.',
	refused: {
		self: 'C’est ta propre adresse.',
		already: 'Cette personne est déjà dans la liste.',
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
	withdrawn: 'Cette invitation n’existe plus.',
	noInvitation: 'Cette invitation n’existe plus, ou elle a été envoyée à une autre adresse.',
	notYours: (account) =>
		`Il n’y a pas d’invitation pour ${account} ici. Si l’email est arrivé à une autre adresse, connecte-toi avec celle-là. Sinon, demande qu’on t’invite de nouveau.`,
	otherAddress: 'Changer d’adresse',
	signInFor: 'Pour voir l’invitation, utilise l’adresse qui a reçu l’email.',
	ownTwin:
		'Tu as déjà cette table\u00a0: la tienne et celle-ci ne peuvent pas être ouvertes ensemble.',
	rival: (table, owner) =>
		`Cette table ne peut pas être ouverte avec «\u00a0${table}\u00a0», partagée par ${owner}. Quitte d’abord celle-là.`,
	full: 'Tu as déjà autant de tables partagées que possible. Quittes-en une d’abord.'
};

export default { en, fr };

export const share = area({ en, fr });
