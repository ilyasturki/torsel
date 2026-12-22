import type { Actor, Lookup } from './access.ts';
import type { Clock } from './clock.ts';
import { parseClock } from './clock.ts';
import { imagesOf } from './images.ts';
import { compositeOf, keyOf } from './parts.ts';
import type { FieldDef, Kind, Rec, Value } from './model.ts';
import { CREATED, DELETED, isDeleted } from './model.ts';
import type { Workspace } from './workspace.ts';

export const ROLES = ['viewer', 'editor'] as const;

export type Role = (typeof ROLES)[number];

export const isRole = (value: unknown): value is Role =>
	(ROLES as readonly unknown[]).includes(value);

export type ShareState = 'pending' | 'accepted' | 'refused';

/** A table someone shares with the account, before its yes: all it gets to know of it. `id` is the base that will hold it. */
export type Invitation = { id: string; owner: string; table: string; role: Role };

const MAX_NAME = 60;

/** A stranger's name for a table as one line of plain text. */
export function plainName(name: string): string {
	const letters = [...name.replace(/[\p{C}\s]+/gu, ' ').trim()];
	return letters.length > MAX_NAME ? `${letters.slice(0, MAX_NAME).join('')}…` : letters.join('');
}

/** Who deleted a row that isn't theirs, under the clock of that deletion. */
export const DELETED_BY = '_by';

const TABLE = /^t_([0-9a-z]{1,32})$/u;
const SHARED = /^s_([0-9a-z]{1,32})_[0-9a-f]{12}$/u;

/** A guest holds each table shared with them in a base of its own, which exists for them alone. Two owners may use one table id: `owner` is a print of the account it comes from. */
export function sharedBaseId(table: string, owner: string): string | null {
	const match = TABLE.exec(table);
	return match === null ? null : `s_${match[1]}_${owner}`;
}

export function sharedTableId(base: string): string | null {
	const match = SHARED.exec(base);
	return match === null ? null : `t_${match[1]}`;
}

export const isSharedBase = (base: string | undefined): base is string =>
	base !== undefined && SHARED.test(base);

export function sharedBase(id: string, owner: string, role: Role): Rec {
	return { id, kind: 'base', base: id, parent: '', data: { name: owner, role }, clocks: {} };
}

export function roleOf(rec: Rec | undefined): Role | null {
	const role = rec?.kind === 'base' ? rec.data.role : undefined;
	return isRole(role) ? role : null;
}

export function guestLocked(
	get: Lookup,
	actor: Actor,
	base: string,
	kind: Kind,
	parent: string,
	stored: Rec | undefined,
	key: string
): boolean {
	if (kind === 'view') {
		// Kept on the device: the owner's view never hears of it.
		return actor.path !== 'device' || key !== compositeOf('view') || stored === undefined;
	}
	if (kind !== 'row' || roleOf(get(base)) !== 'editor') return true;
	if (key === DELETED) return false;
	if (key === CREATED) return stored !== undefined;
	const field = get(key);
	return (
		field?.kind !== 'field' ||
		field.parent !== parent ||
		isDeleted(field) ||
		field.data.type === 'link' ||
		field.data.type === 'formula'
	);
}

/** Whether a guest may write this value: a shape no field type holds would break the owner's screens. */
export function fitsCell(type: Value | undefined, value: Value): boolean {
	if (Array.isArray(value)) {
		return type === 'image'
			? imagesOf(value).length === value.length
			: value.every((item) => typeof item === 'string');
	}
	return typeof value !== 'object' || value === null;
}

/** The e-mail of the guest who deleted the row, null when its owner did. */
export function deletedBy(rec: Rec): string | null {
	const by = rec.data[DELETED_BY];
	return isDeleted(rec) && typeof by === 'string' && rec.clocks[DELETED_BY] === rec.clocks[DELETED]
		? by
		: null;
}

/** A stored formula that folds the rows of other tables: it names them, or a field that isn't its own table's. */
export function readsElsewhere(expr: Value | undefined, own: ReadonlySet<string>): boolean {
	if (typeof expr !== 'string') return false;
	return [...expr.matchAll(/\{\{([a-z]_[0-9a-z]+)\}\}/gu)].some(([, id]) => !own.has(id));
}

/** The field that keeps a table from being shared: it needs the rows of another table. */
export function crossing(ws: Workspace, tableId: string): FieldDef | null {
	const fields = ws.fields(tableId);
	// A formula over a deleted field of the table reads nothing elsewhere.
	const own = new Set(ws.everChildren(tableId, 'field').map((rec) => rec.id));
	return (
		fields.find((field) => field.type === 'link') ??
		fields.find((field) => field.type === 'formula' && readsElsewhere(field.expr, own)) ??
		null
	);
}

const OWN = 'own';

export function ownClock(clock: Clock): Clock {
	return clock.replace(/[^.]+$/u, OWN);
}

/** The owner's view with the settings the guest changed here laid over it. */
export function withOwnSettings(held: Rec | undefined, sent: Rec): Rec {
	const key = compositeOf(sent.kind);
	if (sent.kind !== 'view' || key === undefined || held === undefined) return sent;
	const mine = Object.entries(held.clocks).filter(
		([at, clock]) => keyOf(at) === key && parseClock(clock).node === OWN
	);
	if (mine.length === 0) return sent;
	const values = (value: Value | undefined): Record<string, Value> =>
		typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
	const here = values(held.data[key]);
	const config = { ...values(sent.data[key]) };
	for (const [at] of mine) {
		const names = at === key ? Object.keys(here) : [at.slice(key.length + 1)];
		for (const name of names) {
			if (name in here) config[name] = here[name];
			else delete config[name];
		}
	}
	return {
		...sent,
		data: { ...sent.data, [key]: config },
		clocks: { ...sent.clocks, ...Object.fromEntries(mine) }
	};
}
