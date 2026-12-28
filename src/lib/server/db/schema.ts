import {
	blob,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

import type { Change, Rec } from '../../core/model.ts';
import type { ConnectorAuth, ConnectorValue, Sample } from '../../core/connector.ts';
import { LINK_MODES } from '../../core/links.ts';
import type { ActionStatus, CardAsk, RowMeta } from '../../core/thread.ts';

export const users = sqliteTable(
	'users',
	{
		id: text('id').notNull(),
		email: text('email').notNull().unique(),
		passwordHash: text('password_hash'),
		emailVerifiedAt: integer('email_verified_at', { mode: 'timestamp_ms' }),
		googleSub: text('google_sub').unique(),
		claimNonceHash: text('claim_nonce_hash'),
		timeZone: text('time_zone'),
		links: text('links', { enum: LINK_MODES }).notNull().default('auto'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [primaryKey({ columns: [table.id] })]
);

export type User = typeof users.$inferSelect;

export const authTokens = sqliteTable(
	'auth_tokens',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		label: text('label').notNull(),
		kind: text('kind', { enum: ['web', 'device', 'api', 'oauth'] }).notNull(),
		// What an api or oauth token may do over MCP: `read` lists and reads, `write` changes data too.
		access: text('access', { enum: ['read', 'write'] })
			.notNull()
			.default('write'),
		tokenHash: text('token_hash').notNull().unique(),
		tokenPrefix: text('token_prefix').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
		// An oauth token's consent and audience: it works only on `resource`, and dies with its grant.
		grantId: text('grant_id').references(() => oauthGrants.id, { onDelete: 'cascade' }),
		resource: text('resource')
	},
	(table) => [
		primaryKey({ columns: [table.id] }),
		index('auth_tokens_user_idx').on(table.userId),
		index('auth_tokens_grant_idx').on(table.grantId)
	]
);

export type AuthToken = typeof authTokens.$inferSelect;

/** Clients that registered themselves (RFC 7591); a client known by its metadata URL has no row. */
export const oauthClients = sqliteTable(
	'oauth_clients',
	{
		id: text('id').notNull(),
		name: text('name').notNull(),
		redirectUris: text('redirect_uris', { mode: 'json' }).notNull().$type<string[]>(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		// Set by its first grant: a client keeps its id after a revoke, so a used registration stays.
		usedAt: integer('used_at', { mode: 'timestamp_ms' })
	},
	(table) => [primaryKey({ columns: [table.id] })]
);

/** One consent: a client's standing access to an account, which its tokens and refresh tokens hang off. */
export const oauthGrants = sqliteTable(
	'oauth_grants',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		clientId: text('client_id').notNull(),
		clientName: text('client_name').notNull(),
		access: text('access', { enum: ['read', 'write'] }).notNull(),
		resource: text('resource').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' })
	},
	(table) => [primaryKey({ columns: [table.id] }), index('oauth_grants_user_idx').on(table.userId)]
);

export type OAuthGrant = typeof oauthGrants.$inferSelect;

// A used row stays until it expires: presenting it again is the reuse that revokes the grant.
export const oauthRefreshTokens = sqliteTable(
	'oauth_refresh_tokens',
	{
		tokenHash: text('token_hash').notNull(),
		grantId: text('grant_id')
			.notNull()
			.references(() => oauthGrants.id, { onDelete: 'cascade' }),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		usedAt: integer('used_at', { mode: 'timestamp_ms' })
	},
	(table) => [
		primaryKey({ columns: [table.tokenHash] }),
		index('oauth_refresh_tokens_grant_idx').on(table.grantId)
	]
);

/** An authorization request from the client's redirect to the consent, then the code it earned. */
export const oauthRequests = sqliteTable(
	'oauth_requests',
	{
		id: text('id').notNull(),
		clientId: text('client_id').notNull(),
		clientName: text('client_name').notNull(),
		clientHost: text('client_host'),
		redirectUri: text('redirect_uri').notNull(),
		loopbackOnly: integer('loopback_only', { mode: 'boolean' }).notNull(),
		state: text('state'),
		codeChallenge: text('code_challenge').notNull(),
		resource: text('resource').notNull(),
		access: text('access', { enum: ['read', 'write'] }).notNull(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		decidedAt: integer('decided_at', { mode: 'timestamp_ms' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
		codeHash: text('code_hash').unique(),
		usedAt: integer('used_at', { mode: 'timestamp_ms' }),
		grantId: text('grant_id')
	},
	(table) => [primaryKey({ columns: [table.id] })]
);

export type OAuthRequest = typeof oauthRequests.$inferSelect;

export const emailTokens = sqliteTable(
	'email_tokens',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		purpose: text('purpose', { enum: ['verify', 'login'] }).notNull(),
		tokenHash: text('token_hash').notNull().unique(),
		codeHash: text('code_hash'),
		codeAttempts: integer('code_attempts').notNull().default(0),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		usedAt: integer('used_at', { mode: 'timestamp_ms' })
	},
	(table) => [primaryKey({ columns: [table.id] }), index('email_tokens_user_idx').on(table.userId)]
);

export const syncCounters = sqliteTable(
	'sync_counters',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		nextSeq: integer('next_seq').notNull().default(1)
	},
	(table) => [primaryKey({ columns: [table.userId] })]
);

// The random mark given with each watermark: a device holding one that isn't here saw writes this database has lost.
export const syncMarks = sqliteTable(
	'sync_marks',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		seq: integer('seq').notNull(),
		mark: text('mark').notNull()
	},
	(table) => [primaryKey({ columns: [table.userId, table.seq] })]
);

export const records = sqliteTable(
	'records',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		id: text('id').notNull(),
		baseId: text('base_id').notNull(),
		seq: integer('seq').notNull(),
		record: text('record', { mode: 'json' }).notNull().$type<Rec>()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.id] }),
		index('records_user_seq_idx').on(table.userId, table.seq),
		index('records_user_base_idx').on(table.userId, table.baseId),
		// SQLite uses it only for a query that spells the same condition, literal included.
		index('records_user_shape_idx')
			.on(table.userId)
			.where(sql`json_extract(${table.record}, '$.kind') <> 'row'`)
	]
);

// An invitation to `email`, which has an account or not. Access is `guestId`, set once that account said yes.
export const shares = sqliteTable(
	'shares',
	{
		ownerId: text('owner_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tableId: text('table_id').notNull(),
		email: text('email').notNull(),
		role: text('role', { enum: ['viewer', 'editor'] }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		guestId: text('guest_id').references(() => users.id, { onDelete: 'set null' }),
		refused: integer('refused', { mode: 'boolean' }).notNull().default(false)
	},
	(table) => [
		primaryKey({ columns: [table.ownerId, table.tableId, table.email] }),
		index('shares_email_idx').on(table.email),
		// A device holds records by id alone: never two tables of one id.
		uniqueIndex('shares_guest_table_idx').on(table.guestId, table.tableId)
	]
);

// What a guest has shown they hold: an image of the owner's is theirs to name in a row only then.
export const guestImages = sqliteTable(
	'guest_images',
	{
		ownerId: text('owner_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		baseId: text('base_id').notNull(),
		imageId: text('image_id').notNull(),
		guestId: text('guest_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' })
	},
	(table) => [primaryKey({ columns: [table.ownerId, table.baseId, table.imageId, table.guestId] })]
);

export const threads = sqliteTable(
	'threads',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		// The person renamed it: no generated title replaces theirs.
		named: integer('named', { mode: 'boolean' }).notNull().default(false),
		// The credential of the connected tool whose changes it holds, null for the assistant's own.
		source: text('source'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
		// Out of the history but restorable, its undo with it, until the sweep takes it.
		deletedAt: integer('deleted_at', { mode: 'timestamp_ms' })
	},
	(table) => [
		primaryKey({ columns: [table.id] }),
		index('threads_user_updated_idx').on(table.userId, table.updatedAt),
		index('threads_user_source_idx').on(table.userId, table.source)
	]
);

// Append-only and replayed byte for byte: editing a sent row invalidates the thinking blocks after it.
export const threadMessages = sqliteTable(
	'thread_messages',
	{
		threadId: text('thread_id')
			.notNull()
			.references(() => threads.id, { onDelete: 'cascade' }),
		seq: integer('seq').notNull(),
		role: text('role', { enum: ['user', 'assistant', 'event'] }).notNull(),
		content: text('content', { mode: 'json' }).notNull().$type<unknown>(),
		meta: text('meta', { mode: 'json' }).$type<RowMeta>(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [primaryKey({ columns: [table.threadId, table.seq] })]
);

export const threadActions = sqliteTable(
	'thread_actions',
	{
		threadId: text('thread_id')
			.notNull()
			.references(() => threads.id, { onDelete: 'cascade' }),
		id: text('id').notNull(),
		seq: integer('seq').notNull(),
		turn: integer('turn').notNull(),
		summary: text('summary').notNull(),
		changes: text('changes', { mode: 'json' }).notNull().$type<Change[]>(),
		before: text('before', { mode: 'json' }).notNull().$type<Change[]>(),
		status: text('status').notNull().$type<ActionStatus>(),
		// What the card asks the person, such as approving a connected service.
		connection: text('connection', { mode: 'json' }).$type<CardAsk>(),
		reported: integer('reported', { mode: 'boolean' }).notNull().default(false)
	},
	(table) => [primaryKey({ columns: [table.threadId, table.id] })]
);

// Uploaded ahead of the message that carries them, so `thread_id` is set only once it is sent.
export const threadFiles = sqliteTable(
	'thread_files',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		threadId: text('thread_id').references(() => threads.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		type: text('type').notNull(),
		size: integer('size').notNull(),
		data: blob('data', { mode: 'buffer' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [primaryKey({ columns: [table.id] }), index('thread_files_user_idx').on(table.userId)]
);

export const aiUsage = sqliteTable(
	'ai_usage',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		at: integer('at', { mode: 'timestamp_ms' }).notNull(),
		// Millionths of a dollar.
		cost: integer('cost').notNull()
	},
	(table) => [
		index('ai_usage_user_at_idx').on(table.userId, table.at),
		index('ai_usage_at_idx').on(table.at)
	]
);

// Kept under the base that holds them; base ids repeat across accounts (`b_home`), so the account keys them too.
export const blobs = sqliteTable(
	'blobs',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		baseId: text('base_id').notNull(),
		id: text('id').notNull(),
		type: text('type').notNull(),
		size: integer('size').notNull(),
		w: integer('w').notNull(),
		h: integer('h').notNull(),
		data: blob('data', { mode: 'buffer' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		// When the sweep first found no live record naming it; null while one does.
		unnamedSince: integer('unnamed_since', { mode: 'timestamp_ms' })
	},
	(table) => [primaryKey({ columns: [table.userId, table.baseId, table.id] })]
);

// `size` is what the image will weigh, held against the account's storage from its first part.
export const blobUploads = sqliteTable(
	'blob_uploads',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		baseId: text('base_id').notNull(),
		id: text('id').notNull(),
		size: integer('size').notNull(),
		data: blob('data', { mode: 'buffer' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		// Who sends it, when it is someone the account shares a table with.
		guestId: text('guest_id').references(() => users.id, { onDelete: 'cascade' })
	},
	(table) => [primaryKey({ columns: [table.userId, table.baseId, table.id] })]
);

// A table that fills itself from a link; the field each path lands in is the field record's `path`.
export const sources = sqliteTable(
	'sources',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tableId: text('table_id').notNull(),
		baseId: text('base_id').notNull(),
		// Never holds a key: a query key lives in `secret` and is put back just before sending.
		url: text('url').notNull(),
		auth: text('auth', { enum: ['none', 'header', 'query', 'bearer', 'basic'] })
			.notNull()
			.default('none'),
		authName: text('auth_name'),
		secret: text('secret'),
		hint: text('hint'),
		rows: text('rows'),
		key: text('key'),
		filter: text('filter'),
		every: text('every', { enum: ['manual', 'hour', 'day'] }).notNull(),
		missing: text('missing', { enum: ['remove', 'keep'] }).notNull(),
		nextAt: integer('next_at', { mode: 'timestamp_ms' }),
		lastAt: integer('last_at', { mode: 'timestamp_ms' }),
		lastOkAt: integer('last_ok_at', { mode: 'timestamp_ms' }),
		failures: integer('failures').notNull().default(0),
		problem: text('problem'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		primaryKey({ columns: [table.userId, table.tableId] }),
		index('sources_next_idx').on(table.nextAt)
	]
);

export type Source = typeof sources.$inferSelect;
export const savedPrompts = sqliteTable(
	'saved_prompts',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		text: text('text').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [primaryKey({ columns: [table.id] }), index('saved_prompts_user_idx').on(table.userId)]
);

// The token is kept as is, unlike `auth_tokens`: the owner copies the link again, and it opens only what the view shows.
export const publications = sqliteTable(
	'publications',
	{
		token: text('token').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		viewId: text('view_id').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		primaryKey({ columns: [table.token] }),
		uniqueIndex('publications_user_view_idx').on(table.userId, table.viewId)
	]
);

export type Publication = typeof publications.$inferSelect;

export const connectors = sqliteTable(
	'connectors',
	{
		id: text('id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		url: text('url').notNull(),
		body: text('body'),
		items: text('items'),
		title: text('title').notNull(),
		subtitle: text('subtitle'),
		values: text('result_values', { mode: 'json' }).notNull().$type<ConnectorValue[]>(),
		auth: text('auth', { enum: ['none', 'header', 'query', 'bearer'] })
			.notNull()
			.$type<ConnectorAuth['kind']>(),
		authName: text('auth_name'),
		secret: text('secret'),
		// Set while a change to a service once approved waits again; the column keeps its unused name.
		revises: text('hint'),
		example: text('example'),
		sample: text('sample', { mode: 'json' }).notNull().$type<Sample[]>(),
		// Null until the person approved it: nothing is searched on it before.
		approvedAt: integer('approved_at', { mode: 'timestamp_ms' }),
		version: integer('version').notNull().default(1),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		// Set while its removal can still be undone: hidden from everything but that undo.
		removedAt: integer('removed_at', { mode: 'timestamp_ms' })
	},
	(table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export type ConnectorRow = typeof connectors.$inferSelect;
