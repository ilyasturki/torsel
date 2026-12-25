import type { LinkMode } from '../../core/links.ts';
import type { AuthToken, User } from '../db/schema.ts';

export type PublicToken = {
	id: string;
	label: string;
	kind: AuthToken['kind'];
	access: AuthToken['access'];
	prefix: string;
	createdAt: number;
	lastUsedAt: number | null;
	expiresAt: number | null;
	current: boolean;
};

export type PublicUser = {
	id: string;
	email: string;
	createdAt: number;
	hasPassword: boolean;
	links: LinkMode;
};

export function publicUser(user: User): PublicUser {
	return {
		id: user.id,
		email: user.email,
		createdAt: user.createdAt.getTime(),
		hasPassword: user.passwordHash !== null,
		links: user.links
	};
}

export function publicToken(token: AuthToken, current: boolean): PublicToken {
	return {
		id: token.id,
		label: token.label,
		kind: token.kind,
		access: token.access,
		prefix: token.tokenPrefix,
		createdAt: token.createdAt.getTime(),
		lastUsedAt: token.lastUsedAt === null ? null : token.lastUsedAt.getTime(),
		expiresAt: token.expiresAt === null ? null : token.expiresAt.getTime(),
		current
	};
}
