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
	invited: (person: string) => `Shared with ${person}`,
	notMailed: (person: string) => `${person} has access, but the email couldn’t be sent.`,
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
		many: 'A table can be shared with 50 people at most.'
	}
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
	invited: (person) => `Partagée avec ${person}`,
	notMailed: (person) => `${person} a accès à la table, mais l’email n’est pas parti.`,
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
		many: 'Une table se partage avec 50 personnes au plus.'
	}
};

export default { en, fr };

export const share = area({ en, fr });
